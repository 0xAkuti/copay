// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {TestUSD} from "../src/TestUSD.sol";

contract TestUSDTest is Test {
    TestUSD usd;
    address owner = makeAddr("owner");
    address payee = makeAddr("payee");
    address alice;
    uint256 alicePk;

    function setUp() public {
        vm.chainId(1413695561);
        vm.warp(1_765_000_000);
        usd = new TestUSD(owner);
        (alice, alicePk) = makeAddrAndKey("alice");
        usd.faucet(alice, 50e6);
    }

    function _sign3009(bytes32 typehash, address to, uint256 value, uint256 validBefore, bytes32 nonce)
        internal
        view
        returns (bytes memory)
    {
        bytes32 structHash = keccak256(abi.encode(typehash, alice, to, value, 0, validBefore, nonce));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", usd.DOMAIN_SEPARATOR(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(alicePk, digest);
        return abi.encodePacked(r, s, v);
    }

    function test_onlyMinterMints() public {
        vm.expectRevert(TestUSD.NotMinter.selector);
        usd.mint(alice, 1);
        vm.prank(owner);
        usd.mint(alice, 1);
    }

    function test_decimalsAndFaucetLimit() public {
        assertEq(usd.decimals(), 6);
        vm.expectRevert(TestUSD.FaucetLimit.selector);
        usd.faucet(alice, 101e6);
    }

    function test_transferWithAuthorization() public {
        bytes memory sig = _sign3009(usd.TRANSFER_WITH_AUTHORIZATION_TYPEHASH(), payee, 1e6, block.timestamp + 60, "n1");
        usd.transferWithAuthorization(alice, payee, 1e6, 0, block.timestamp + 60, "n1", sig);
        assertEq(usd.balanceOf(payee), 1e6);
        assertTrue(usd.authorizationState(alice, "n1"));

        vm.expectRevert(TestUSD.AuthorizationAlreadyUsed.selector);
        usd.transferWithAuthorization(alice, payee, 1e6, 0, block.timestamp + 60, "n1", sig);
    }

    function test_transferWithAuthorization_expired() public {
        bytes memory sig = _sign3009(usd.TRANSFER_WITH_AUTHORIZATION_TYPEHASH(), payee, 1e6, block.timestamp + 60, "n1");
        vm.warp(block.timestamp + 60);
        vm.expectRevert(TestUSD.AuthorizationExpired.selector);
        usd.transferWithAuthorization(alice, payee, 1e6, 0, block.timestamp, "n1", sig);
    }


    function test_permit() public {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256("Permit(address owner,address spender,uint256 value,uint256 nonce,uint256 deadline)"),
                alice,
                payee,
                5e6,
                usd.nonces(alice),
                block.timestamp + 60
            )
        );
        (uint8 v, bytes32 r, bytes32 s) =
            vm.sign(alicePk, keccak256(abi.encodePacked("\x19\x01", usd.DOMAIN_SEPARATOR(), structHash)));
        usd.permit(alice, payee, 5e6, block.timestamp + 60, v, r, s);
        assertEq(usd.allowance(alice, payee), 5e6);
    }
}
