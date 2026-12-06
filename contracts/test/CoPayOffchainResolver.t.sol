// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {CoPayOffchainResolver, IResolverService} from "../src/CoPayOffchainResolver.sol";

contract CoPayOffchainResolverTest is Test {
    CoPayOffchainResolver r;
    address owner = makeAddr("owner");
    address signer;
    uint256 signerPk;
    bytes name = hex"086274632d7269736b0873657276696365730474657374036574680000"; // btc-risk.services.test.eth (any bytes do)
    bytes query = abi.encodeWithSignature("text(bytes32,string)", bytes32(uint256(1)), "agent-endpoint[x402]");

    function setUp() public {
        vm.warp(1_765_000_000);
        (signer, signerPk) = makeAddrAndKey("signer");
        address[] memory s = new address[](1);
        s[0] = signer;
        r = new CoPayOffchainResolver(owner, "https://copay.test/v1/ens/ccip", s);
    }

    function _answer(uint256 pk, uint64 expires, bytes memory request, bytes memory result) internal view returns (bytes memory) {
        (uint8 v, bytes32 rr, bytes32 ss) = vm.sign(pk, r.makeSignatureHash(address(r), expires, request, result));
        return abi.encode(result, expires, abi.encodePacked(rr, ss, v));
    }

    function test_resolveDefersToTheGateway() public {
        bytes memory callData = abi.encodeCall(IResolverService.resolve, (name, query));
        string[] memory urls = new string[](1);
        urls[0] = "https://copay.test/v1/ens/ccip";
        vm.expectRevert(
            abi.encodeWithSelector(
                CoPayOffchainResolver.OffchainLookup.selector, address(r), urls, callData, r.resolveWithProof.selector, callData
            )
        );
        r.resolve(name, query);
    }

    function test_acceptsTheSignersAnswer() public view {
        bytes memory req = abi.encodeCall(IResolverService.resolve, (name, query));
        bytes memory result = abi.encode("https://copay.test/v1/r/btc-risk");
        assertEq(r.resolveWithProof(_answer(signerPk, uint64(block.timestamp + 300), req, result), req), result);
    }

    function test_rejectsOtherSignersExpiredAndSwappedAnswers() public {
        bytes memory req = abi.encodeCall(IResolverService.resolve, (name, query));
        bytes memory result = abi.encode("https://copay.test/v1/r/btc-risk");
        (address mallory, uint256 malloryPk) = makeAddrAndKey("mallory");
        bytes memory byMallory = _answer(malloryPk, uint64(block.timestamp + 300), req, result);
        vm.expectRevert(abi.encodeWithSelector(CoPayOffchainResolver.InvalidSigner.selector, mallory));
        r.resolveWithProof(byMallory, req);

        bytes memory expired = _answer(signerPk, uint64(block.timestamp - 1), req, result);
        vm.expectRevert(CoPayOffchainResolver.SignatureExpired.selector);
        r.resolveWithProof(expired, req);

        // An answer signed for another request doesn't verify for this one.
        bytes memory other = abi.encodeCall(IResolverService.resolve, (name, abi.encodeWithSignature("text(bytes32,string)", bytes32(uint256(1)), "url")));
        bytes memory signed = _answer(signerPk, uint64(block.timestamp + 300), other, result);
        vm.expectRevert();
        r.resolveWithProof(signed, req);
    }

    function test_onlyOwnerManagesUrlAndSigners() public {
        vm.expectRevert(CoPayOffchainResolver.Unauthorized.selector);
        r.setUrl("https://evil.example");
        vm.prank(owner);
        r.setUrl("https://copay2.test/v1/ens/ccip");
        assertEq(r.url(), "https://copay2.test/v1/ens/ccip");
        vm.prank(owner);
        r.setSigner(signer, false);
        assertFalse(r.signers(signer));
    }

    function test_isAnExtendedResolver() public view {
        assertTrue(r.supportsInterface(0x9061b923));
        assertTrue(r.supportsInterface(0x01ffc9a7));
        assertFalse(r.supportsInterface(0xffffffff));
    }
}
