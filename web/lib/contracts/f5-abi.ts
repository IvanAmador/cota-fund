import { parseAbi } from "viem";

export const IdentityRegistryAbi = parseAbi([
  "function approve(address who, uint8 jurisdiction)", "function revoke(address who)",
  "function setFrozen(address who, bool frozen)", "function remove(address who)", "function isApproved(address who) view returns (bool)",
  "function isFrozen(address who) view returns (bool)", "function jurisdictionOf(address who) view returns (uint8)",
  "event Removed(address indexed who)",
  "error NotRegistered()", "error AccountFrozen()", "error InvalidJurisdiction()", "error OwnableUnauthorizedAccount(address account)",
]);
export const AttestationAbi = parseAbi([
  "function attest(uint256 maxValueUsd6, uint64 validUntil, string issuerLabel)",
  "function maxValueUsd6() view returns (uint256)", "function validUntil() view returns (uint64)",
  "function attestedAt() view returns (uint64)", "function valid() view returns (bool)",
  "error ExpiryNotFuture()", "error OwnableUnauthorizedAccount(address account)",
]);
export const JurisdictionModuleAbi = parseAbi([
  "function allowed(uint8 jurisdiction) view returns (bool)",
  "function setAllowed(uint8 jurisdiction, bool isAllowed)",
  "error OwnableUnauthorizedAccount(address account)",
]);
export const LockupModuleAbi = parseAbi([
  "function lockupSeconds() view returns (uint64)", "function setLockup(uint64 seconds_)",
  "function nextReleaseIn(address account) view returns (uint256)",
  "error OwnableUnauthorizedAccount(address account)",
]);
export const MaxBalanceModuleAbi = parseAbi([
  "function maxBps() view returns (uint16)", "function setMaxBps(uint16 newBps)",
  "error MaxBpsTooHigh()", "error OwnableUnauthorizedAccount(address account)",
]);
export const MockUSDAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)", "function faucet()",
  "function approve(address spender, uint256 value) returns (bool)",
  "function faucetWindowStart(address account) view returns (uint256)",
  "function faucetMinted(address account) view returns (uint256)",
  "function burn(uint256 amount)",
  "function mint(address to, uint256 amount)",
  "error FaucetLimit(uint256 availableAfter)",
  "error ERC20InsufficientBalance(address sender, uint256 balance, uint256 needed)",
  "error OwnableUnauthorizedAccount(address account)",
]);
export const SubscriptionAbi = parseAbi([
  "function subscribe(uint256 qty)",
  "function subscribeWithLimit(uint256 qty, uint256 maxPaymentUsd6, uint64 deadline)",
  "error ZeroQuantity()",
  "error PriceAboveLimit(uint256 payment, uint256 max)",
  "error DeadlineExpired()",
  "error TransferRestricted(uint8 code, uint256 data)",
]);
export const NavReadAbi = parseAbi([
  "function navWithSource() view returns (uint256 usd6, uint64 ts, bool fresh, uint8 source)",
]);
export const FundReadAbi = parseAbi([
  "function balanceOf(address account) view returns (uint256)",
  "function totalSupply() view returns (uint256)",
  "function paused() view returns (bool)",
  "function unpause()",
  "function preview(address from, address to, uint256 qty) view returns ((uint8 code, uint256 data)[] failures)",
]);
export const FundFactoryAbi = parseAbi([
  "function fundCount() view returns (uint256)",
  "function fundAt(uint256 index) view returns ((address token, address compliance, address jurisdiction, address lockup, address maxBalance, address fundNav, address fallbackOracle, address router, address attestation, address subscription))",
  "function feedInfo(address feed) view returns (bool allowed, uint8 decimals, uint64 maxAge)",
  "function createFund((string name,string symbol,(address feed,uint16 weightBps,uint8 assetDecimals)[] basket,uint64 lockupSeconds,uint16 maxBps,uint8[] jurisdictions,address fallbackSigner,uint64 fallbackMaxAge,uint256 authorizedShares,uint256 initialNavUsd6) params) returns ((address token,address compliance,address jurisdiction,address lockup,address maxBalance,address fundNav,address fallbackOracle,address router,address attestation,address subscription))",
  "event FundCreated(uint256 indexed index,address indexed token,string name)",
  "event FeedSet(address indexed feed,uint8 decimals,uint64 maxAge)",
  "error FeedNotAllowed(address feed)", "error InvalidBasket()", "error InvalidParams()", "error ZeroAddress()",
  "error PricingNotSet()", "error FeedNotFresh(address feed)", "error DuplicateFeed(address feed)", "error InvalidAssets()", "error NotSubscription()",
  "error OwnableUnauthorizedAccount(address account)",
]);
export const FundNavReadAbi = parseAbi([
  "function assets() view returns ((address feed, uint16 weightBps, uint256 qty, int256 price, uint256 updatedAt, uint256 valueUsd6, bool fresh)[] views)",
  "function plUsd6() view returns (uint256)",
  "function cashUsd6() view returns (uint256)",
  "function physicalCashUsd6() view returns (uint256)",
  "function authorizedShares() view returns (uint256)",
  "function initialNavUsd6() view returns (uint256)",
  "function positionsValueUsd6() view returns (uint256 value, uint64 ts, bool fresh)",
  "function navWithSource() view returns (uint256 usd6, uint64 ts, bool fresh, uint8 source)",
]);
