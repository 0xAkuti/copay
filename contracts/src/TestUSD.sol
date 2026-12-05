// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ERC20} from "solady/tokens/ERC20.sol";
import {ECDSA} from "solady/utils/ECDSA.sol";

/// @title TestUSD
/// @notice 6-decimal test stablecoin for chains without a native USD token (Tachi Signet).
///         Supports EIP-2612 `permit` (gasless approvals for agents) and EIP-3009
///         `transferWithAuthorization`, which the x402 EVM `exact` scheme uses. Built on Solady to stay under Tachi's 1M gas per-transaction cap.
contract TestUSD is ERC20 {
    bytes32 public constant TRANSFER_WITH_AUTHORIZATION_TYPEHASH = keccak256(
        "TransferWithAuthorization(address from,address to,uint256 value,uint256 validAfter,uint256 validBefore,bytes32 nonce)"
    );

    /// @notice Max amount anyone can mint per call from the public faucet (100 tUSD).
    uint256 public constant FAUCET_MAX = 100e6;

    bytes32 private constant _NAME_HASH = keccak256("CoPay Test USD");

    /// @notice Only account allowed to `mint` without the faucet cap.
    address public immutable minter;

    mapping(address authorizer => mapping(bytes32 nonce => bool used)) public authorizationState;

    event AuthorizationUsed(address indexed authorizer, bytes32 indexed nonce);

    error AuthorizationNotYetValid();
    error AuthorizationExpired();
    error AuthorizationAlreadyUsed();
    error InvalidAuthorizationSignature();
    error NotMinter();
    error FaucetLimit();

    constructor(address minter_) {
        minter = minter_;
    }

    function name() public pure override returns (string memory) {
        return "CoPay Test USD";
    }

    function symbol() public pure override returns (string memory) {
        return "tUSD";
    }

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function _constantNameHash() internal pure override returns (bytes32) {
        return _NAME_HASH;
    }

    function mint(address to, uint256 amount) external {
        if (msg.sender != minter) revert NotMinter();
        _mint(to, amount);
    }

    /// @notice Public test faucet: lets agents fund themselves on test networks.
    function faucet(address to, uint256 amount) external {
        if (amount > FAUCET_MAX) revert FaucetLimit();
        _mint(to, amount);
    }

    // ── EIP-3009 ────────────────────────────────────────────────────────────

    function transferWithAuthorization(
        address from,
        address to,
        uint256 value,
        uint256 validAfter,
        uint256 validBefore,
        bytes32 nonce,
        bytes calldata signature
    ) external {
        if (block.timestamp <= validAfter) revert AuthorizationNotYetValid();
        if (block.timestamp >= validBefore) revert AuthorizationExpired();
        if (authorizationState[from][nonce]) revert AuthorizationAlreadyUsed();
        bytes32 structHash =
            keccak256(abi.encode(TRANSFER_WITH_AUTHORIZATION_TYPEHASH, from, to, value, validAfter, validBefore, nonce));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR(), structHash));
        if (ECDSA.tryRecoverCalldata(digest, signature) != from) revert InvalidAuthorizationSignature();
        authorizationState[from][nonce] = true;
        emit AuthorizationUsed(from, nonce);
        _transfer(from, to, value);
    }


}
