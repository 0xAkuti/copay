// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

import {ECDSA} from "solady/utils/ECDSA.sol";
import {SafeTransferLib} from "solady/utils/SafeTransferLib.sol";
import {SafeCastLib} from "solady/utils/SafeCastLib.sol";

/// @title CoPaySettlement
/// @notice All-or-nothing settlement of pooled purchases between independent agents.
///
/// Agents never send transactions here. They sign an EIP-712 `Authorization` that binds a spend
/// to one request key, a maximum amount and a deadline. A CoPay relayer submits a batch of
/// charges for one purchase. The batch settles only if every charge is valid and the total covers
/// the purchase cost; otherwise the whole call reverts and nobody is charged.
///
/// Deployed identically on Hedera (USDC via its HTS ERC-20 facade) and Tachi (TestUSD). Kept small
/// on purpose: Tachi caps every transaction, deploys included, at 1,000,000 gas.
contract CoPaySettlement {
    // ── Types ───────────────────────────────────────────────────────────────

    /// @dev One participant's charge. Mirrors the signed `Authorization` (its `key` is the batch
    ///      key) plus the amount actually charged and a compact EIP-2098 signature (r, vs).
    struct Charge {
        address payer;
        uint256 maxAmount; // per-authorization spending cap, in token units
        uint256 deadline; // unix seconds; invalid after this
        uint256 nonce; // unordered nonce (bitmap), single use
        uint256 amount; // actual amount charged (<= maxAmount)
        bytes32 r;
        bytes32 vs;
    }

    struct Limits {
        uint128 dailyCap; // 0 = no daily cap
        uint64 day; // day index (timestamp / 1 days) of `spentToday`
        uint128 spentToday;
    }

    /// @dev Why a charge was rejected (in `ChargeRejected`). To pre-validate, simulate `settle`
    ///      with `eth_call` / `tachi_evmCall` from a relayer address.
    enum Reason {
        OK,
        ZeroAmount,
        Expired,
        AmountAboveMax,
        NonceUsed,
        BadSignature,
        DailyCapExceeded
    }

    /// @notice What agents sign (EIP-712 primary type).
    bytes32 internal constant AUTHORIZATION_TYPEHASH = keccak256(
        "Authorization(address payer,bytes32 key,uint256 maxAmount,uint256 deadline,uint256 nonce)"
    );
    bytes32 internal constant SET_DAILY_CAP_TYPEHASH =
        keccak256("SetDailyCap(address payer,uint128 dailyCap,uint256 deadline,uint256 nonce)");

    // ── State ───────────────────────────────────────────────────────────────

    address public immutable token;
    /// @notice EIP-712 domain ("CoPaySettlement", "1", chainid, this), fixed at deploy.
    bytes32 public immutable DOMAIN_SEPARATOR;
    address public owner;
    address public treasury;
    mapping(address relayer => bool allowed) public isRelayer;
    mapping(address payer => Limits) public limits;
    mapping(address payer => mapping(uint256 word => uint256 bitmap)) internal _nonceBitmap;
    mapping(bytes32 purchaseId => bool done) public settled;

    // ── Events ──────────────────────────────────────────────────────────────

    event Settled(bytes32 indexed purchaseId, bytes32 indexed key, uint256 participants, uint256 total, uint256 cost);
    event Charged(bytes32 indexed purchaseId, address indexed payer, uint256 amount, uint256 nonce);
    event DailyCapSet(address indexed payer, uint128 dailyCap);
    event NonceInvalidated(address indexed payer, uint256 nonce);
    event RelayerSet(address indexed relayer, bool allowed);
    event TreasurySet(address indexed treasury);
    event OwnerSet(address indexed owner);

    // ── Errors ──────────────────────────────────────────────────────────────

    error NotOwner();
    error NotRelayer();
    error ZeroAddress();
    error EmptyBatch();
    error AlreadySettled(bytes32 purchaseId);
    error PayersNotSorted(uint256 index);
    error ChargeRejected(uint256 index, Reason reason);
    error BelowThreshold(uint256 total, uint256 cost);
    error SignatureExpired();
    error InvalidSignature();
    error NonceAlreadyUsed();

    modifier onlyOwner() {
        if (msg.sender != owner) revert NotOwner();
        _;
    }

    constructor(address token_, address treasury_, address relayer_, address owner_) {
        if (token_ == address(0) || treasury_ == address(0) || owner_ == address(0)) revert ZeroAddress();
        token = token_;
        DOMAIN_SEPARATOR = keccak256(
            abi.encode(
                keccak256("EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"),
                keccak256("CoPaySettlement"),
                keccak256("1"),
                block.chainid,
                address(this)
            )
        );
        owner = owner_;
        treasury = treasury_;
        emit OwnerSet(owner_);
        emit TreasurySet(treasury_);
        if (relayer_ != address(0)) {
            isRelayer[relayer_] = true;
            emit RelayerSet(relayer_, true);
        }
    }

    // ── Settlement ──────────────────────────────────────────────────────────

    /// @notice Settle one purchase atomically.
    /// @param purchaseId unique id of the upstream purchase (idempotency guard)
    /// @param key        request key every authorization was signed for
    /// @param cost       threshold: the sum of charges must be at least this
    /// @param charges    one per participant, sorted by strictly ascending payer address
    function settle(bytes32 purchaseId, bytes32 key, uint256 cost, Charge[] calldata charges)
        external
        returns (uint256 total)
    {
        if (!isRelayer[msg.sender]) revert NotRelayer();
        if (charges.length == 0) revert EmptyBatch();
        if (settled[purchaseId]) revert AlreadySettled(purchaseId);
        settled[purchaseId] = true;

        address prev;
        address to = treasury;
        uint64 today = uint64(block.timestamp / 1 days);
        for (uint256 i; i < charges.length; ++i) {
            Charge calldata c = charges[i];
            if (c.payer <= prev) revert PayersNotSorted(i);
            prev = c.payer;

            Reason r = _check(key, c, today);
            if (r != Reason.OK) revert ChargeRejected(i, r);

            _useNonce(c.payer, c.nonce);
            _addSpend(c.payer, c.amount, today);
            total += c.amount;

            SafeTransferLib.safeTransferFrom(token, c.payer, to, c.amount);
            emit Charged(purchaseId, c.payer, c.amount, c.nonce);
        }
        if (total < cost) revert BelowThreshold(total, cost);
        emit Settled(purchaseId, key, charges.length, total, cost);
    }

    /// @notice EIP-712 digest an agent signs for an `Authorization`.
    function hashAuthorization(address payer, bytes32 key, uint256 maxAmount, uint256 deadline, uint256 nonce)
        public
        view
        returns (bytes32)
    {
        return _hashTypedData(keccak256(abi.encode(AUTHORIZATION_TYPEHASH, payer, key, maxAmount, deadline, nonce)));
    }

    // ── Payer guardrails ────────────────────────────────────────────────────

    function setDailyCap(uint128 dailyCap) external {
        limits[msg.sender].dailyCap = dailyCap;
        emit DailyCapSet(msg.sender, dailyCap);
    }

    /// @notice Gasless variant for agents without gas funds (e.g. no VTXOs on Tachi).
    function setDailyCapWithSig(address payer, uint128 dailyCap, uint256 deadline, uint256 nonce, bytes32 r, bytes32 vs)
        external
    {
        if (block.timestamp > deadline) revert SignatureExpired();
        bytes32 digest =
            _hashTypedData(keccak256(abi.encode(SET_DAILY_CAP_TYPEHASH, payer, dailyCap, deadline, nonce)));
        if (ECDSA.tryRecover(digest, r, vs) != payer) revert InvalidSignature();
        _useNonce(payer, nonce);
        limits[payer].dailyCap = dailyCap;
        emit DailyCapSet(payer, dailyCap);
    }

    function invalidateNonce(uint256 nonce) external {
        _useNonce(msg.sender, nonce);
        emit NonceInvalidated(msg.sender, nonce);
    }

    function isNonceUsed(address payer, uint256 nonce) public view returns (bool) {
        return _nonceBitmap[payer][nonce >> 8] & (1 << (nonce & 0xff)) != 0;
    }

    // ── Admin ───────────────────────────────────────────────────────────────

    function setRelayer(address relayer, bool allowed) external onlyOwner {
        isRelayer[relayer] = allowed;
        emit RelayerSet(relayer, allowed);
    }

    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroAddress();
        treasury = treasury_;
        emit TreasurySet(treasury_);
    }

    function setOwner(address owner_) external onlyOwner {
        if (owner_ == address(0)) revert ZeroAddress();
        owner = owner_;
        emit OwnerSet(owner_);
    }

    // ── Internals ───────────────────────────────────────────────────────────

    function _check(bytes32 key, Charge calldata c, uint64 today) internal view returns (Reason) {
        if (c.amount == 0) return Reason.ZeroAmount;
        if (block.timestamp > c.deadline) return Reason.Expired;
        if (c.amount > c.maxAmount) return Reason.AmountAboveMax;
        if (isNonceUsed(c.payer, c.nonce)) return Reason.NonceUsed;
        // A charge for a different key recovers a different signer, so key binding is enforced here.
        bytes32 digest = hashAuthorization(c.payer, key, c.maxAmount, c.deadline, c.nonce);
        if (ECDSA.tryRecover(digest, c.r, c.vs) != c.payer) return Reason.BadSignature;
        Limits memory l = limits[c.payer];
        if (l.dailyCap != 0 && (l.day == today ? l.spentToday : 0) + c.amount > l.dailyCap) {
            return Reason.DailyCapExceeded;
        }
        return Reason.OK;
    }

    function _useNonce(address payer, uint256 nonce) internal {
        uint256 bit = 1 << (nonce & 0xff);
        uint256 word = nonce >> 8;
        uint256 bitmap = _nonceBitmap[payer][word];
        if (bitmap & bit != 0) revert NonceAlreadyUsed();
        _nonceBitmap[payer][word] = bitmap | bit;
    }

    /// @dev Spend is only tracked for payers with a daily cap (saves a cold SSTORE per charge).
    function _addSpend(address payer, uint256 amount, uint64 today) internal {
        Limits storage l = limits[payer];
        if (l.dailyCap == 0) return;
        if (l.day != today) {
            l.day = today;
            l.spentToday = 0;
        }
        l.spentToday += SafeCastLib.toUint128(amount);
    }

    function _hashTypedData(bytes32 structHash) internal view returns (bytes32) {
        return keccak256(abi.encodePacked("\x19\x01", DOMAIN_SEPARATOR, structHash));
    }
}
