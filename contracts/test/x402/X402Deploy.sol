// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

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

/// Deploys the facet-split x402 contracts in the same order as the Tachi deploy script.
library X402Deploy {
    function batchSettlement() internal returns (address) {
        return address(
            new BatchSettlementRouter(
                address(new BatchDepositFacet()),
                address(new BatchWithdrawFacet()),
                address(new BatchClaimFacet()),
                address(new BatchClaimSigFacet()),
                address(new BatchRefundFacet()),
                address(new BatchViewFacet())
            )
        );
    }

    /// TokenStore first (owned by the router's predicted address), then the facets, then the router.
    function authCaptureEscrow(address deployer, uint256 nonce) internal returns (address router) {
        address predicted = computeCreateAddress(deployer, nonce + 4);
        address ts = address(new TokenStore(predicted));
        router = address(
            new AuthCaptureEscrowRouter(
                address(new EscrowAuthFacet(ts)), address(new EscrowRefundFacet(ts)), address(new EscrowCaptureFacet(ts))
            )
        );
        require(router == predicted, "router address");
    }

    function computeCreateAddress(address deployer, uint256 nonce) internal pure returns (address) {
        require(nonce > 0 && nonce < 0x80, "nonce range");
        return address(uint160(uint256(keccak256(abi.encodePacked(bytes1(0xd6), bytes1(0x94), deployer, uint8(nonce))))));
    }
}
