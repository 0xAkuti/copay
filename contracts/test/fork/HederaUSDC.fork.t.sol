// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {htsSetup} from "hedera-forking/htsSetup.sol";
import {IERC20} from "forge-std/interfaces/IERC20.sol";
import {CoPaySettlement} from "../../src/CoPaySettlement.sol";
import {SettlementHelper} from "../utils/SettlementHelper.sol";

/// Runs against a Hedera fork with real USDC (HTS token 0.0.456858) through its ERC-20 facade.
///   forge test --match-path 'test/fork/*' --fork-url hedera_mainnet
contract HederaUSDCForkTest is SettlementHelper {
    IERC20 constant USDC = IERC20(0x000000000000000000000000000000000006f89a);
    /// @dev Large mainnet USDC holder (0.0.10956172), impersonated to fund test agents
    ///      (`deal` cannot locate emulated HTS balance slots).
    address constant USDC_WHALE = 0x0000000000000000000000000000000000A72D8C;
    bytes32 constant KEY = keccak256("GET https://api.example/hbar/price");

    CoPaySettlement settlement;
    address treasury = makeAddr("copay-treasury");
    address relayer = makeAddr("relayer");
    Signer[] agents;

    function setUp() public {
        vm.skip(block.chainid != 295 && block.chainid != 296);
        htsSetup();
        _etchHip719Proxy(address(USDC));
        settlement = new CoPaySettlement(address(USDC), treasury, relayer, address(this));
        Signer[] memory s = _signers(3);
        for (uint256 i; i < s.length; ++i) {
            agents.push(s[i]);
            vm.prank(USDC_WHALE);
            USDC.transfer(s[i].addr, 5e6);
            vm.prank(s[i].addr);
            USDC.approve(address(settlement), 1e6);
        }
    }

    /// @dev Hedera mainnet now serves HTS token code as an EIP-7702-style delegation
    ///      (`0xef0100…0167`), which hedera-forking v0.1.2 does not understand. Replace it with the
    ///      HIP-719 token proxy (forwards `redirectForToken(token, calldata)` to 0x167) so the
    ///      emulation handles ERC-20 calls exactly like on the network.
    function _etchHip719Proxy(address token) internal {
        bytes memory code = vm.parseBytes(
            string.concat(
                "0x6080604052348015600f57600080fd5b506000610167905077618dc65e",
                _stripHexPrefix(vm.toString(token)),
                "600052366000602037600080366018016008845af43d806000803e8160008114605857816000f35b816000fdfea2646970667358221220d8378feed472ba49a0005514ef7087017f707b45fb9bf56bb81bb93ff19a238b64736f6c634300080b0033"
            )
        );
        vm.etch(token, code);
    }

    function _stripHexPrefix(string memory s) internal pure returns (string memory) {
        bytes memory b = bytes(s);
        bytes memory out = new bytes(b.length - 2);
        for (uint256 i; i < out.length; ++i) out[i] = b[i + 2];
        return string(out);
    }

    function test_usdcFacade() public view {
        assertEq(USDC.symbol(), "USDC");
        assertEq(USDC.decimals(), 6);
        assertEq(USDC.balanceOf(agents[0].addr), 5e6);
        assertEq(USDC.allowance(agents[0].addr, address(settlement)), 1e6);
    }

    function test_poolSettlesInUSDC() public {
        CoPaySettlement.Charge[] memory cs = new CoPaySettlement.Charge[](3);
        for (uint256 i; i < 3; ++i) {
            cs[i] = _charge(settlement, agents[i], KEY, 0.02e6, 0.0167e6, block.timestamp + 60, i);
        }
        vm.prank(relayer);
        settlement.settle("hedera-p1", KEY, 0.05e6, cs);
        assertEq(USDC.balanceOf(treasury), 3 * 0.0167e6);
        assertEq(USDC.balanceOf(agents[0].addr), 5e6 - 0.0167e6);
        assertEq(USDC.allowance(agents[0].addr, address(settlement)), 1e6 - 0.0167e6);
    }

    function test_overAllowance_revertsAll() public {
        CoPaySettlement.Charge[] memory cs = new CoPaySettlement.Charge[](2);
        cs[0] = _charge(settlement, agents[0], KEY, 2e6, 0.5e6, block.timestamp + 60, 1);
        cs[1] = _charge(settlement, agents[1], KEY, 2e6, 1.5e6, block.timestamp + 60, 1); // > approved 1 USDC
        vm.prank(relayer);
        vm.expectRevert();
        settlement.settle("hedera-p2", KEY, 0, cs);
        assertEq(USDC.balanceOf(agents[0].addr), 5e6);
        assertEq(USDC.balanceOf(treasury), 0);
    }
}
