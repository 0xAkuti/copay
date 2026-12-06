// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ECDSA} from "solady/utils/ECDSA.sol";

/// @notice The gateway endpoint a CCIP-Read client calls (ERC-3668); its answer comes back to `resolveWithProof`.
interface IResolverService {
    function resolve(bytes calldata name, bytes calldata data)
        external
        view
        returns (bytes memory result, uint64 expires, bytes memory sig);
}

/// @title CoPayOffchainResolver
/// @notice Resolves every name under the parent it is set on, e.g. `<listing>.services.copayagent.eth`
///         (ENSIP-10 wildcard), with records CoPay's gateway signs off chain (ERC-3668 CCIP-Read). Listing names
///         follow the live catalog without a transaction per listing. They carry no payees: those stay on chain
///         on the instance name. Signature format of ENS's reference OffchainResolver.
contract CoPayOffchainResolver {
    error OffchainLookup(address sender, string[] urls, bytes callData, bytes4 callbackFunction, bytes extraData);
    error Unauthorized();
    error SignatureExpired();
    error InvalidSigner(address signer);

    event OwnerChanged(address owner);
    event UrlChanged(string url);
    event SignerChanged(address signer, bool allowed);

    address public owner;
    /// @notice Gateway endpoint (POST, ERC-3668), e.g. https://copay-testnet.akuti.xyz/v1/ens/ccip
    string public url;
    mapping(address => bool) public signers;

    constructor(address owner_, string memory url_, address[] memory signers_) {
        owner = owner_;
        url = url_;
        for (uint256 i; i < signers_.length; ++i) signers[signers_[i]] = true;
        emit OwnerChanged(owner_);
        emit UrlChanged(url_);
    }

    modifier onlyOwner() {
        if (msg.sender != owner) revert Unauthorized();
        _;
    }

    function setOwner(address owner_) external onlyOwner {
        owner = owner_;
        emit OwnerChanged(owner_);
    }

    function setUrl(string calldata url_) external onlyOwner {
        url = url_;
        emit UrlChanged(url_);
    }

    function setSigner(address signer, bool allowed) external onlyOwner {
        signers[signer] = allowed;
        emit SignerChanged(signer, allowed);
    }

    /// @notice ENSIP-10: always defers to the gateway.
    function resolve(bytes calldata name, bytes calldata data) external view returns (bytes memory) {
        bytes memory callData = abi.encodeCall(IResolverService.resolve, (name, data));
        string[] memory urls = new string[](1);
        urls[0] = url;
        revert OffchainLookup(address(this), urls, callData, this.resolveWithProof.selector, callData);
    }

    /// @notice Accepts the gateway's answer if one of the signers signed it for this resolver and request.
    function resolveWithProof(bytes calldata response, bytes calldata extraData) external view returns (bytes memory) {
        (bytes memory result, uint64 expires, bytes memory sig) = abi.decode(response, (bytes, uint64, bytes));
        if (expires < block.timestamp) revert SignatureExpired();
        address signer = ECDSA.recover(makeSignatureHash(address(this), expires, extraData, result), sig);
        if (!signers[signer]) revert InvalidSigner(signer);
        return result;
    }

    function makeSignatureHash(address target, uint64 expires, bytes memory request, bytes memory result)
        public
        pure
        returns (bytes32)
    {
        return keccak256(abi.encodePacked(hex"1900", target, expires, keccak256(request), keccak256(result)));
    }

    /// @notice ERC-165 and IExtendedResolver (ENSIP-10).
    function supportsInterface(bytes4 id) external pure returns (bool) {
        return id == 0x01ffc9a7 || id == 0x9061b923;
    }
}
