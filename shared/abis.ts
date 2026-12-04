import { parseAbi } from 'viem';
export const redeemerAbi = parseAbi([
  'function register(address credit)',
  'function spend(address credit, uint256 amount, bytes32 jobId)',
  'function isCredit(address) view returns (bool)',
  'function jobUsed(address spender, bytes32 jobId) view returns (bool)',
  'event Spent(address indexed credit, address indexed spender, uint256 amount, bytes32 indexed jobId)',
]);
export const creditAbi = parseAbi([
  'function transfer(address to, uint256 amount) returns (bool)',
  'function balanceOf(address) view returns (uint256)',
  'function windowStart() view returns (uint64)',
  'function windowEnd() view returns (uint64)',
  'function maxOutputTokens() view returns (uint32)',
]);
export const hookAbi = parseAbi(['function setAgent(address agent, bool allowed)']);
/** The parts of a Bloxchain account the scripts read directly, so a whitelist answer does not depend on the SDK. */
export const accountAbi = parseAbi([
  'function getFunctionWhitelistTargets(bytes4 functionSelector) view returns (address[])',
]);
