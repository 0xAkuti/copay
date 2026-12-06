import { parseAbi, type Address } from "viem";

/**
 * ENSv2 deployments (docs.ens.domains/learn/deployments). `universalResolver` is the upgradable proxy
 * every client uses; `userRegistryFactory` is the factory that deploys UserRegistry proxies (mainnet
 * has a dedicated one; on Sepolia the VerifiableFactory does both).
 */
export const ENSV2 = {
  mainnet: {
    chainId: 1,
    ethRegistrar: "0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81",
    ethRegistry: "0xf60aba43e1f7f3dab1186ff03b561401c9df85e2",
    permissionedResolverImpl: "0x565b0f456a04ac9b48758190e90030623cff57c5",
    userRegistryImpl: "0x3269b830b61b3186dc6d2f57cab118e2fbc3e2df",
    verifiableFactory: "0x77510ba162dfea3d8989e3f0928a691b345730d2",
    userRegistryFactory: "0x6b9bcaad92b05ed24d3e01950048b73e8633053f",
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    defaultReverseRegistrar: "0xd86e32499ecafe9c181dd7410f93a1a9bb61ef0d",
    /** Payment token for .eth registrations (Circle USDC). */
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
    /** Chainlink ETH/USD, to value gas in the books. */
    ethUsdFeed: "0x5f4eC3Df9cbd43714FE2740f5E3616155c5b8419",
    explorer: "https://etherscan.io",
  },
  sepolia: {
    chainId: 11155111,
    ethRegistrar: "0xf633e7fc17e2bbe0d0965d18ec1821dcb754a3d3",
    ethRegistry: "0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4",
    permissionedResolverImpl: "0x115eb53f0c60696633855f90b138178fb40b2b2c",
    userRegistryImpl: "0x0822d199699f0a9d378617817a1439663234a126",
    verifiableFactory: "0xda70306c98e97ece36f997a21368e53298572991",
    userRegistryFactory: "0xda70306c98e97ece36f997a21368e53298572991",
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    defaultReverseRegistrar: "0x36f97328e843e37520cbf530e9402791c2754066",
    /** ENS's MockUSDC on Sepolia (registrations are paid in it). */
    usdc: "0x240b0316df57887dbbe58b586508b19e633a14aa",
    ethUsdFeed: undefined,
    explorer: "https://sepolia.etherscan.io",
  },
} as const satisfies Record<string, { chainId: number; ethUsdFeed?: Address; explorer: string } & Record<string, unknown>>;

export type EnsChain = keyof typeof ENSV2;
export const ensChain = (c: string): EnsChain => {
  if (c !== "mainnet" && c !== "sepolia") throw new Error(`ENS chain must be mainnet or sepolia, not ${c}`);
  return c;
};

export const ethRegistrarAbi = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)",
]);

/** PermissionedRegistry / UserRegistry (the .eth registry and every subregistry share this API). */
export const registryAbi = parseAbi([
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants)",
  "function register(string label, address owner, address registry, address resolver, uint256 roleBitmap, uint64 expiry) returns (uint256)",
  "function unregister(uint256 anyId)",
  "function renew(uint256 anyId, uint64 newExpiry)",
  "function setSubregistry(uint256 anyId, address registry)",
  "function setResolver(uint256 anyId, address resolver)",
  "function setParent(address parent, string label)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function revokeRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
  "function getSubregistry(string label) view returns (address)",
  "function getResolver(string label) view returns (address)",
  "function getOwner(uint256 anyId) view returns (address)",
  "function getExpiry(uint256 anyId) view returns (uint64)",
  "function getTokenId(uint256 anyId) view returns (uint256)",
  "function getStatus(uint256 anyId) view returns (uint8)",
]);

export const permissionedResolverAbi = parseAbi([
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants, bytes[] calls)",
  "function multicall(bytes[] calls) returns (bytes[] results)",
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "function grantRootRoles(uint256 roleBitmap, address account) returns (bool)",
  "function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)",
  "function linkToNode(bytes sourceName, bytes32 targetNode)",
  "function linkToRecord(bytes sourceName, uint256 recordId)",
  "function getRecordId(bytes32 node) view returns (uint256)",
  "function resolve(bytes name, bytes data) view returns (bytes)",
  "function text(bytes32 node, string key) view returns (string)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function addr(bytes32 node, uint256 coinType) view returns (bytes)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
  "function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)",
]);

export const universalResolverAbi = parseAbi([
  "function resolve(bytes name, bytes data) view returns (bytes result, address resolver)",
  "function resolveWithGateways(bytes name, bytes data, string[] gateways) view returns (bytes result, address resolver)",
  "function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)",
]);

export const verifiableFactoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
]);

export const reverseRegistrarAbi = parseAbi(["function setName(address account, string name)"]);

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

export const chainlinkAbi = parseAbi(["function latestRoundData() view returns (uint80, int256 answer, uint256, uint256 updatedAt, uint80)"]);

/** PermissionedResolver roles (PermissionedResolverLib). Admin bits sit 128 above each role. */
export const ROLE = {
  SET_ADDRESS: 1n << 0n,
  SET_TEXT: 1n << 4n,
  SET_CONTENTHASH: 1n << 8n,
  SET_ABI: 1n << 12n,
  SET_INTERFACE: 1n << 16n,
  SET_NAME: 1n << 20n,
  SET_DATA: 1n << 24n,
  LINK: 1n << 28n,
  UPGRADE: 1n << 124n,
} as const;

/** PermissionedRegistry roles (RegistryRolesLib). */
export const REG_ROLE = {
  REGISTRAR: 1n << 0n,
  REGISTER_RESERVED: 1n << 4n,
  SET_PARENT: 1n << 8n,
  UNREGISTER: 1n << 12n,
  RENEW: 1n << 16n,
  SET_SUBREGISTRY: 1n << 20n,
  SET_RESOLVER: 1n << 24n,
  CAN_TRANSFER: 1n << 28n,
  SET_URI: 1n << 36n,
  UPGRADE: 1n << 124n,
} as const;

const withAdmin = (r: bigint) => r | (r << 128n);

/** Every resolver role plus its admin bit: what the human owner holds on its own resolver. */
export const OWNER_ROLES = Object.values(ROLE).reduce((m, r) => m | withAdmin(r), 0n);

/** What an agent operator holds on the resolver it runs (writes records, links; no upgrades, cannot grant). */
export const OPERATOR_RESOLVER_ROLES = ROLE.SET_ADDRESS | ROLE.SET_TEXT | ROLE.SET_DATA | ROLE.LINK;

/** Every registry role plus admin (the human owner of a subregistry). */
export const REGISTRY_OWNER_ROLES = Object.values(REG_ROLE).reduce((m, r) => m | withAdmin(r), 0n);

/** What the agent may do in a fleet subregistry: spawn, renew and prune names; nothing structural. */
export const FLEET_OPERATOR_ROLES = REG_ROLE.REGISTRAR | REG_ROLE.RENEW | REG_ROLE.UNREGISTER;

/**
 * Roles a name's owner gets on its own token (like the .eth registrar grants): point the name at its
 * own resolver or subregistry, and transfer it.
 */
export const NAME_OWNER_ROLES = withAdmin(REG_ROLE.SET_SUBREGISTRY) | withAdmin(REG_ROLE.SET_RESOLVER) | (REG_ROLE.CAN_TRANSFER << 128n);

/** ENSIP-11 coin type for an EVM chain (ENSIP-9 60 for Ethereum mainnet). */
export const evmCoinType = (chainId: number | bigint) => (BigInt(chainId) === 1n ? 60n : 0x80000000n | BigInt(chainId));
