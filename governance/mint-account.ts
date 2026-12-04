// governance/mint-account.ts: mint the governed bidder's BasicAccount. The OWNER wallet must send this itself.
import official from '@bloxchain/contracts/official-deployed-addresses.json' with { type: 'json' };
import { BasicFactory, resolveOfficialNetwork, assertNetworkIsOfficial, getOfficialBasicMint, basicFactorySendGasLimit } from '@bloxchain/sdk';
import { sepolia } from 'viem/chains';
import { publicClient, walletFor, addr } from '../shared/config';

const owner = walletFor('OWNER_PK');
const network = resolveOfficialNetwork(official as any, 11155111);
assertNetworkIsOfficial(network);
const { factory: factoryAddress } = getOfficialBasicMint(network);
const factory = new BasicFactory(publicClient as any, owner as any, factoryAddress, sepolia, basicFactorySendGasLimit(network));
const result = await factory.cloneBlox(
  { initialOwner: owner.account.address, broadcaster: addr('BROADCASTER_ADDRESS'), recovery: addr('RECOVERY_ADDRESS'), timeLockPeriodSec: 86_400n },
  { from: owner.account.address },
);
const receipt = await result.wait();
console.log('GOVERNED_ACCOUNT=' + factory.cloneAddressFromReceipt(receipt as any));
