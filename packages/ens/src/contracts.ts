import { parseAbi, type Address } from "viem";

export const ENSV2 = {
  mainnet: {
    chainId: 1,
    ethRegistrar: "0xd6d8369e55c94ae8afa714e6cf7ab5be54d5cc81",
    ethRegistry: "0xf60aba43e1f7f3dab1186ff03b561401c9df85e2",
    permissionedResolverImpl: "0x565b0f456a04ac9b48758190e90030623cff57c5",
    verifiableFactory: "0x77510ba162dfea3d8989e3f0928a691b345730d2",
    universalResolver: "0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe",
    usdc: "0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48",
  },
} as const satisfies Record<string, Record<string, Address | number>>;

export const ethRegistrarAbi = parseAbi([
  "function isAvailable(string label) view returns (bool)",
  "function MIN_COMMITMENT_AGE() view returns (uint64)",
  "function getRegisterPrice(string label, uint64 duration, address paymentToken) view returns (uint256 base, uint256 premium)",
  "function makeCommitment(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, bytes32 referrer) pure returns (bytes32)",
  "function commit(bytes32 commitment)",
  "function commitmentAt(bytes32 commitment) view returns (uint64)",
  "function register(string label, address owner, bytes32 secret, address subregistry, address resolver, uint64 duration, address paymentToken, bytes32 referrer) returns (uint256 tokenId)",
]);

export const permissionedResolverAbi = parseAbi([
  "struct Grant { address account; uint256 roleBitmap; }",
  "function initialize(Grant[] grants, bytes[] calls)",
  "function multicall(bytes[] calls) returns (bytes[] results)",
  "function setText(bytes name, string key, string value)",
  "function setData(bytes name, string key, bytes value)",
  "function setAddress(bytes name, uint256 coinType, bytes addressBytes)",
  "function grantSetterRoles(bytes setter, address account) returns (bool)",
  "function text(bytes32 node, string key) view returns (string)",
  "function data(bytes32 node, string key) view returns (bytes)",
  "function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)",
]);

export const verifiableFactoryAbi = parseAbi([
  "function deployProxy(address implementation, uint256 salt, bytes data) returns (address)",
  "function predictProxyAddress(address deployer, uint256 salt) view returns (address)",
]);

export const erc20Abi = parseAbi([
  "function approve(address spender, uint256 amount) returns (bool)",
  "function allowance(address owner, address spender) view returns (uint256)",
  "function balanceOf(address) view returns (uint256)",
]);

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

/** Every role plus its admin bit: what the human owner holds on root. */
export const OWNER_ROLES = Object.values(ROLE).reduce((m, r) => m | r | (r << 128n), 0n);

/** ENSIP-11 coin type for an EVM chain. */
export const evmCoinType = (chainId: number) => (chainId === 1 ? 60n : 0x80000000n | BigInt(chainId));
