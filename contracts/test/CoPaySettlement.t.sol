// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {CoPaySettlement} from "../src/CoPaySettlement.sol";
import {TestUSD} from "../src/TestUSD.sol";
import {SettlementHelper} from "./utils/SettlementHelper.sol";

contract CoPaySettlementTest is SettlementHelper {
    uint256 constant TACHI_CHAIN_ID = 1413695561; // 0x54434849 "TCHI"
    bytes32 constant KEY = keccak256("GET https://api.example/btc/risk?window=5m");

    TestUSD usd;
    CoPaySettlement settlement;
    address owner = makeAddr("owner");
    address treasury = makeAddr("treasury");
    address relayer = makeAddr("relayer");
    Signer[] agents;

    function setUp() public {
        vm.chainId(TACHI_CHAIN_ID); // sign against the Tachi EIP-712 domain
        vm.warp(1_765_000_000);
        usd = new TestUSD(owner);
        settlement = new CoPaySettlement(address(usd), treasury, relayer, owner);
        Signer[] memory s = _signers(3);
        for (uint256 i; i < s.length; ++i) {
            agents.push(s[i]);
            usd.faucet(s[i].addr, 10e6);
            vm.prank(s[i].addr);
            usd.approve(address(settlement), type(uint256).max);
        }
    }

    function _pool(uint256 amountEach, uint256 maxEach) internal view returns (CoPaySettlement.Charge[] memory cs) {
        cs = new CoPaySettlement.Charge[](agents.length);
        for (uint256 i; i < agents.length; ++i) {
            cs[i] = _charge(settlement, agents[i], KEY, maxEach, amountEach, block.timestamp + 60, i + 1);
        }
    }

    // ── Happy path ──────────────────────────────────────────────────────────

    function test_settlesPoolAtomically() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.prank(relayer);
        uint256 total = settlement.settle("p1", KEY, 0.36e6, cs);
        assertEq(total, 0.36e6);
        assertEq(usd.balanceOf(treasury), 0.36e6);
        for (uint256 i; i < agents.length; ++i) {
            assertEq(usd.balanceOf(agents[i].addr), 10e6 - 0.12e6);
        }
        assertTrue(settlement.settled("p1"));
    }

    function test_singleBuyerInstantPay() public {
        CoPaySettlement.Charge[] memory cs = new CoPaySettlement.Charge[](1);
        cs[0] = _charge(settlement, agents[0], KEY, 0.3e6, 0.3e6, block.timestamp + 60, 7);
        vm.prank(relayer);
        settlement.settle("p1", KEY, 0.3e6, cs);
        assertEq(usd.balanceOf(treasury), 0.3e6);
    }

    // ── All-or-nothing rejections ───────────────────────────────────────────

    function test_belowThreshold_nobodyCharged() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.1e6, 0.15e6);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(CoPaySettlement.BelowThreshold.selector, 0.3e6, 0.36e6));
        settlement.settle("p1", KEY, 0.36e6, cs);
        assertEq(usd.balanceOf(treasury), 0);
        assertFalse(settlement.settled("p1"));
    }

    function test_overCap_rejectsWholeBatch() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        cs[1] = _charge(settlement, agents[1], KEY, 0.1e6, 0.12e6, block.timestamp + 60, 2); // amount > max
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 1, CoPaySettlement.Reason.AmountAboveMax)
        );
        settlement.settle("p1", KEY, 0.36e6, cs);
        assertEq(usd.balanceOf(treasury), 0);
        assertEq(usd.balanceOf(agents[0].addr), 10e6);
    }

    function test_expired() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.warp(block.timestamp + 61);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 0, CoPaySettlement.Reason.Expired)
        );
        settlement.settle("p1", KEY, 0.36e6, cs);
    }

    function test_keyMismatch() public {
        // Signatures bind the key: settling under another key recovers a different signer.
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 0, CoPaySettlement.Reason.BadSignature)
        );
        settlement.settle("p1", keccak256("other"), 0.36e6, cs);
    }

    function test_badSignature() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        cs[2].maxAmount = 1e6; // tamper after signing
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 2, CoPaySettlement.Reason.BadSignature)
        );
        settlement.settle("p1", KEY, 0.36e6, cs);
    }

    function test_replayRejected() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.startPrank(relayer);
        settlement.settle("p1", KEY, 0.36e6, cs);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 0, CoPaySettlement.Reason.NonceUsed)
        );
        settlement.settle("p2", KEY, 0.36e6, cs);
    }

    function test_duplicateOrUnsortedPayersRejected() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        (cs[0], cs[1]) = (cs[1], cs[0]);
        vm.prank(relayer);
        vm.expectRevert(abi.encodeWithSelector(CoPaySettlement.PayersNotSorted.selector, 1));
        settlement.settle("p1", KEY, 0.36e6, cs);
    }

    function test_onlyRelayer() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.expectRevert(CoPaySettlement.NotRelayer.selector);
        settlement.settle("p1", KEY, 0.36e6, cs);
    }

    function test_purchaseIdreplay() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.startPrank(relayer);
        settlement.settle("p1", KEY, 0.36e6, cs);
        vm.expectRevert(abi.encodeWithSelector(CoPaySettlement.AlreadySettled.selector, bytes32("p1")));
        settlement.settle("p1", KEY, 0, cs);
    }

    function test_insufficientBalance_revertsAll() public {
        Signer memory a = agents[2];
        vm.prank(a.addr);
        usd.transfer(owner, 10e6);
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.prank(relayer);
        vm.expectRevert();
        settlement.settle("p1", KEY, 0.36e6, cs);
        assertEq(usd.balanceOf(agents[0].addr), 10e6);
    }

    // ── Guardrails ──────────────────────────────────────────────────────────

    function test_dailyCap() public {
        Signer memory a = agents[0];
        vm.prank(a.addr);
        settlement.setDailyCap(0.2e6);

        CoPaySettlement.Charge[] memory cs = new CoPaySettlement.Charge[](1);
        cs[0] = _charge(settlement, a, KEY, 0.15e6, 0.15e6, block.timestamp + 60, 1);
        vm.prank(relayer);
        settlement.settle("p1", KEY, 0, cs);
        (,, uint128 spent) = settlement.limits(a.addr);
        assertEq(spent, 0.15e6);

        cs[0] = _charge(settlement, a, KEY, 0.15e6, 0.1e6, block.timestamp + 60, 2);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 0, CoPaySettlement.Reason.DailyCapExceeded)
        );
        settlement.settle("p2", KEY, 0, cs);

        vm.warp(block.timestamp + 1 days); // cap resets next day
        // via-IR may cache block.timestamp across vm.warp; read it from the VM instead.
        cs[0] = _charge(settlement, a, KEY, 0.15e6, 0.1e6, vm.getBlockTimestamp() + 60, 2);
        vm.prank(relayer);
        settlement.settle("p3", KEY, 0, cs);
    }

    function test_setDailyCapWithSig() public {
        Signer memory a = agents[1];
        uint256 deadline = block.timestamp + 60;
        bytes32 structHash = keccak256(abi.encode(keccak256("SetDailyCap(address payer,uint128 dailyCap,uint256 deadline,uint256 nonce)"), a.addr, uint128(5e6), deadline, 99));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", settlement.DOMAIN_SEPARATOR(), structHash));
        (bytes32 r, bytes32 vs) = vm.signCompact(a.pk, digest);
        settlement.setDailyCapWithSig(a.addr, 5e6, deadline, 99, r, vs);
        (uint128 cap,,) = settlement.limits(a.addr);
        assertEq(cap, 5e6);
        assertTrue(settlement.isNonceUsed(a.addr, 99));
    }

    function test_invalidateNonce() public {
        CoPaySettlement.Charge[] memory cs = _pool(0.12e6, 0.15e6);
        vm.prank(agents[0].addr);
        settlement.invalidateNonce(1);
        vm.prank(relayer);
        vm.expectRevert(
            abi.encodeWithSelector(CoPaySettlement.ChargeRejected.selector, 0, CoPaySettlement.Reason.NonceUsed)
        );
        settlement.settle("p1", KEY, 0.36e6, cs);
    }

    function test_domainSeparatorUsesTachiChainId() public view {
        bytes32 expected = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("CoPaySettlement"),
                keccak256("1"),
                TACHI_CHAIN_ID,
                address(settlement)
            )
        );
        assertEq(settlement.DOMAIN_SEPARATOR(), expected);
    }

    // ── Fuzz ────────────────────────────────────────────────────────────────

    function testFuzz_settleConservesFunds(uint64 a0, uint64 a1, uint64 a2) public {
        uint256[3] memory amts = [bound(a0, 1, 10e6), bound(a1, 1, 10e6), bound(a2, 1, 10e6)];
        CoPaySettlement.Charge[] memory cs = new CoPaySettlement.Charge[](3);
        uint256 sum;
        for (uint256 i; i < 3; ++i) {
            cs[i] = _charge(settlement, agents[i], KEY, amts[i], amts[i], block.timestamp + 60, i);
            sum += amts[i];
        }
        uint256 supply = usd.totalSupply();
        vm.prank(relayer);
        settlement.settle("f", KEY, sum, cs);
        assertEq(usd.balanceOf(treasury), sum);
        assertEq(usd.totalSupply(), supply);
    }

}
