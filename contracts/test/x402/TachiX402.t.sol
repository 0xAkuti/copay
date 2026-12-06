// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestUSD} from "../../src/TestUSD.sol";
import {x402BatchSettlement} from "../../src/x402/batch/x402BatchSettlement.sol";
import {ERC3009DepositCollector} from "../../src/x402/batch/periphery/ERC3009DepositCollector.sol";
import {AuthCaptureEscrow} from "../../src/x402/escrow/AuthCaptureEscrow.sol";
import {ERC3009PaymentCollector} from "../../src/x402/escrow/collectors/ERC3009PaymentCollector.sol";
import {BatchDepositFacet} from "../../src/x402/batch/BatchDepositFacet.sol";
import {BatchWithdrawFacet} from "../../src/x402/batch/BatchWithdrawFacet.sol";
import {BatchClaimFacet} from "../../src/x402/batch/BatchClaimFacet.sol";
import {BatchClaimSigFacet} from "../../src/x402/batch/BatchClaimSigFacet.sol";
import {BatchRefundFacet} from "../../src/x402/batch/BatchRefundFacet.sol";
import {BatchViewFacet} from "../../src/x402/batch/BatchViewFacet.sol";
import {BatchSettlementRouter} from "../../src/x402/batch/BatchSettlementRouter.sol";
import {EscrowAuthFacet} from "../../src/x402/escrow/EscrowAuthFacet.sol";
import {EscrowCaptureFacet} from "../../src/x402/escrow/EscrowCaptureFacet.sol";
import {EscrowRefundFacet} from "../../src/x402/escrow/EscrowRefundFacet.sol";
import {AuthCaptureEscrowRouter} from "../../src/x402/escrow/AuthCaptureEscrowRouter.sol";
import {TokenStore} from "../../src/x402/escrow/TokenStore.sol";
import {OperatorRefundCollector} from "../../src/x402/escrow/collectors/OperatorRefundCollector.sol";
import {X402Deploy} from "./X402Deploy.sol";

/// The x402 batch-settlement and auth-capture flows CoPay runs on Tachi: TestUSD's EIP-3009
/// `receiveWithAuthorization`, the facet routers and the stock collectors. Also checks every
/// piece deploys under Tachi's 1M gas per-transaction cap.
contract TachiX402Test is Test {
    uint256 constant TACHI_GAS_CAP = 1_000_000;
    bytes32 constant RECEIVE_TYPEHASH = keccak256(
        "ReceiveWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    TestUSD usd;
    x402BatchSettlement batch;
    ERC3009DepositCollector depositCollector;
    AuthCaptureEscrow escrow;
    ERC3009PaymentCollector paymentCollector;

    uint256 payerKey = 0xA11CE;
    address payer;
    address copay = makeAddr("copay"); // receiver, receiverAuthorizer and escrow operator
    address merchant = makeAddr("merchant");

    function setUp() public {
        vm.chainId(1413695561);
        vm.warp(1_765_000_000);
        payer = vm.addr(payerKey);
        usd = new TestUSD(address(this));
        batch = x402BatchSettlement(X402Deploy.batchSettlement());
        depositCollector = new ERC3009DepositCollector(address(batch));
        escrow = AuthCaptureEscrow(X402Deploy.authCaptureEscrow(address(this), vm.getNonce(address(this))));
        paymentCollector = new ERC3009PaymentCollector(address(escrow), address(0));
        usd.mint(payer, 100e6);
    }

    // ── TestUSD receiveWithAuthorization ───────────────────────────────────

    function _receiveSig(address to, uint256 value, uint256 validBefore, bytes32 nonce) internal view returns (bytes memory) {
        bytes32 h = keccak256(abi.encode(RECEIVE_TYPEHASH, payer, to, value, 0, validBefore, nonce));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(payerKey, keccak256(abi.encodePacked("\x19\x01", usd.DOMAIN_SEPARATOR(), h)));
        return abi.encodePacked(r, s, v);
    }

    function test_receiveWithAuthorization_onlyPayee() public {
        bytes memory sig = _receiveSig(merchant, 1e6, block.timestamp + 60, bytes32("n1"));
        vm.expectRevert(TestUSD.CallerMustBePayee.selector);
        usd.receiveWithAuthorization(payer, merchant, 1e6, 0, block.timestamp + 60, bytes32("n1"), sig);
        vm.prank(merchant);
        usd.receiveWithAuthorization(payer, merchant, 1e6, 0, block.timestamp + 60, bytes32("n1"), sig);
        assertEq(usd.balanceOf(merchant), 1e6);
        vm.prank(merchant);
        vm.expectRevert(TestUSD.AuthorizationAlreadyUsed.selector);
        usd.receiveWithAuthorization(payer, merchant, 1e6, 0, block.timestamp + 60, bytes32("n1"), sig);
    }

    function test_receiveSignatureIsNotATransferSignature() public {
        bytes memory sig = _receiveSig(merchant, 1e6, block.timestamp + 60, bytes32("n2"));
        vm.expectRevert(TestUSD.InvalidAuthorizationSignature.selector);
        usd.transferWithAuthorization(payer, merchant, 1e6, 0, block.timestamp + 60, bytes32("n2"), sig);
    }

    // ── batch-settlement: deposit once, claim cumulative vouchers in one batch ─

    function _channel() internal view returns (x402BatchSettlement.ChannelConfig memory) {
        return x402BatchSettlement.ChannelConfig({
            payer: payer,
            payerAuthorizer: payer,
            receiver: copay,
            receiverAuthorizer: copay,
            token: address(usd),
            withdrawDelay: 1 days,
            salt: bytes32(0)
        });
    }

    function test_batch_depositVouchersClaimSettle() public {
        x402BatchSettlement.ChannelConfig memory cfg = _channel();
        bytes32 channelId = batch.getChannelId(cfg);
        uint256 salt = 7;
        uint256 validBefore = block.timestamp + 600;
        bytes memory sig = _receiveSig(address(depositCollector), 5e6, validBefore, keccak256(abi.encode(channelId, salt)));
        batch.deposit(cfg, 5e6, address(depositCollector), abi.encode(uint256(0), validBefore, salt, sig));
        (uint128 balance,) = batch.channels(channelId);
        assertEq(balance, 5e6);
        assertEq(usd.balanceOf(address(batch)), 5e6);

        // Three requests at $0.01 → the latest cumulative voucher (0.03) is the only one claimed.
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(payerKey, batch.getVoucherDigest(channelId, 30_000));
        x402BatchSettlement.VoucherClaim[] memory claims = new x402BatchSettlement.VoucherClaim[](1);
        claims[0] = x402BatchSettlement.VoucherClaim({
            voucher: x402BatchSettlement.Voucher({channel: cfg, maxClaimableAmount: 30_000}),
            signature: abi.encodePacked(r, s, v),
            totalClaimed: 30_000
        });
        vm.prank(copay);
        batch.claim(claims);
        batch.settle(copay, address(usd));
        assertEq(usd.balanceOf(copay), 30_000);
        (balance,) = batch.channels(channelId);
        assertEq(balance, 5e6);
    }

    // ── auth-capture: authorize into escrow, then capture or void ──────────

    function _payment(uint120 maxAmount, uint256 salt) internal view returns (AuthCaptureEscrow.PaymentInfo memory) {
        return AuthCaptureEscrow.PaymentInfo({
            operator: copay,
            payer: payer,
            receiver: merchant,
            token: address(usd),
            maxAmount: maxAmount,
            preApprovalExpiry: uint48(block.timestamp + 600),
            authorizationExpiry: uint48(block.timestamp + 3600),
            refundExpiry: uint48(block.timestamp + 86400),
            minFeeBps: 0,
            maxFeeBps: 1000,
            feeReceiver: address(0),
            salt: salt
        });
    }

    function _collectorData(AuthCaptureEscrow.PaymentInfo memory p) internal view returns (bytes memory) {
        // Memory structs alias: clear the payer for the hash, then put it back.
        p.payer = address(0);
        bytes32 nonce = escrow.getHash(p);
        p.payer = payer;
        return _receiveSig(address(paymentCollector), p.maxAmount, p.preApprovalExpiry, nonce);
    }

    function test_escrow_authorizeThenCaptureWithFee() public {
        AuthCaptureEscrow.PaymentInfo memory p = _payment(2e6, 1);
        bytes memory data = _collectorData(p);
        vm.prank(copay);
        escrow.authorize(p, 2e6, address(paymentCollector), data);
        assertEq(usd.balanceOf(payer), 98e6);
        assertEq(usd.balanceOf(escrow.getTokenStore(copay)), 2e6);

        vm.prank(copay);
        escrow.capture(p, 1_500_000, 150_000, copay);
        assertEq(usd.balanceOf(merchant), 1_350_000);
        assertEq(usd.balanceOf(copay), 150_000);
        (, uint120 capturable, uint120 refundable) = escrow.paymentState(escrow.getHash(p));
        assertEq(capturable, 500_000);
        assertEq(refundable, 1_500_000);
    }

    function test_escrow_voidReturnsFunds() public {
        AuthCaptureEscrow.PaymentInfo memory p = _payment(1e6, 2);
        bytes memory data = _collectorData(p);
        vm.prank(copay);
        escrow.authorize(p, 1e6, address(paymentCollector), data);
        vm.prank(copay);
        escrow.void(p);
        assertEq(usd.balanceOf(payer), 100e6);
    }

    function test_escrow_onlyOperator() public {
        AuthCaptureEscrow.PaymentInfo memory p = _payment(1e6, 3);
        bytes memory data = _collectorData(p);
        vm.expectRevert();
        escrow.authorize(p, 1e6, address(paymentCollector), data);
    }

    function test_escrow_chargeInOneStep() public {
        AuthCaptureEscrow.PaymentInfo memory p = _payment(1e6, 4);
        bytes memory data = _collectorData(p);
        vm.prank(copay);
        escrow.charge(p, 600_000, address(paymentCollector), data, 0, address(0));
        assertEq(usd.balanceOf(merchant), 600_000);
        assertEq(usd.balanceOf(payer), 99_400_000);
    }

    // ── Tachi gas cap ──────────────────────────────────────────────────────

    /// Transaction gas of a CREATE on Tachi (Ethereum gas rules): intrinsic + initcode calldata +
    /// CREATE + initcode words + code deposit, plus 30k for constructor execution (an upper bound
    /// for these constructors). Within ~2% above anvil's measured gasUsed.
    function _deployGas(bytes memory initCode) internal returns (uint256 gasUsed, address a) {
        uint256 calldataGas;
        for (uint256 i; i < initCode.length; ++i) calldataGas += initCode[i] == 0 ? 4 : 16;
        assembly {
            a := create(0, add(initCode, 0x20), mload(initCode))
        }
        require(a != address(0), "create failed");
        gasUsed = 21_000 + calldataGas + 32_000 + 2 * ((initCode.length + 31) / 32) + 200 * a.code.length + 30_000;
    }

    function _assertFits(string memory name, bytes memory initCode) internal returns (address a) {
        uint256 g;
        (g, a) = _deployGas(initCode);
        emit log_named_uint(name, g);
        assertLt(g, TACHI_GAS_CAP, name);
    }

    function test_everyPieceFitsTachiGasCap() public {
        address x = address(0xBEEF);
        _assertFits("TestUSD", abi.encodePacked(type(TestUSD).creationCode, abi.encode(x)));
        _assertFits("BatchDepositFacet", type(BatchDepositFacet).creationCode);
        _assertFits("BatchWithdrawFacet", type(BatchWithdrawFacet).creationCode);
        _assertFits("BatchClaimFacet", type(BatchClaimFacet).creationCode);
        _assertFits("BatchClaimSigFacet", type(BatchClaimSigFacet).creationCode);
        _assertFits("BatchRefundFacet", type(BatchRefundFacet).creationCode);
        _assertFits("BatchViewFacet", type(BatchViewFacet).creationCode);
        _assertFits("BatchSettlementRouter", abi.encodePacked(type(BatchSettlementRouter).creationCode, abi.encode(x, x, x, x, x, x)));
        _assertFits("ERC3009DepositCollector", abi.encodePacked(type(ERC3009DepositCollector).creationCode, abi.encode(x)));
        _assertFits("TokenStore", abi.encodePacked(type(TokenStore).creationCode, abi.encode(x)));
        _assertFits("EscrowAuthFacet", abi.encodePacked(type(EscrowAuthFacet).creationCode, abi.encode(x)));
        _assertFits("EscrowCaptureFacet", abi.encodePacked(type(EscrowCaptureFacet).creationCode, abi.encode(x)));
        _assertFits("EscrowRefundFacet", abi.encodePacked(type(EscrowRefundFacet).creationCode, abi.encode(x)));
        _assertFits("AuthCaptureEscrowRouter", abi.encodePacked(type(AuthCaptureEscrowRouter).creationCode, abi.encode(x, x, x)));
        _assertFits("ERC3009PaymentCollector", abi.encodePacked(type(ERC3009PaymentCollector).creationCode, abi.encode(x, x)));
        _assertFits("OperatorRefundCollector", abi.encodePacked(type(OperatorRefundCollector).creationCode, abi.encode(x)));
    }
}
