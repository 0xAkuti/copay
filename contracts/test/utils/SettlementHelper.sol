// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {Test} from "forge-std/Test.sol";
import {CoPaySettlement} from "../../src/CoPaySettlement.sol";

/// @dev Shared helpers for signing CoPay authorizations in tests.
abstract contract SettlementHelper is Test {
    struct Signer {
        address addr;
        uint256 pk;
    }

    function _signers(uint256 n) internal returns (Signer[] memory s) {
        s = new Signer[](n);
        for (uint256 i; i < n; ++i) {
            (address a, uint256 pk) = makeAddrAndKey(string.concat("agent", vm.toString(i)));
            s[i] = Signer(a, pk);
        }
        // sort ascending by address (settle requires strictly ascending payers)
        for (uint256 i = 1; i < n; ++i) {
            for (uint256 j = i; j > 0 && s[j - 1].addr > s[j].addr; --j) {
                (s[j - 1], s[j]) = (s[j], s[j - 1]);
            }
        }
    }

    function _charge(
        CoPaySettlement settlement,
        Signer memory s,
        bytes32 key,
        uint256 maxAmount,
        uint256 amount,
        uint256 deadline,
        uint256 nonce
    ) internal view returns (CoPaySettlement.Charge memory c) {
        bytes32 digest = settlement.hashAuthorization(s.addr, key, maxAmount, deadline, nonce);
        (bytes32 r, bytes32 vs) = vm.signCompact(s.pk, digest);
        c = CoPaySettlement.Charge(s.addr, maxAmount, deadline, nonce, amount, r, vs);
    }
}
