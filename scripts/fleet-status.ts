import { publicClient, walletFor, env, send, etherscan } from '../shared/config';
import { writeRecords, KEYS, type Rec } from '../shared/ens';
const ROOT = env('PROVIDER_ENS');
const recs: Rec[] = [];
for (const label of (await publicClient.getEnsText({ name: ROOT, key: KEYS.agents }))!.split(',').map((s) => s.trim()).filter(Boolean)) {
  const name = `${label}.${ROOT}`;
  const gen = (await publicClient.getEnsText({ name, key: KEYS.agentGeneration }).catch(() => null)) ?? '1';
  const parent = await publicClient.getEnsText({ name, key: KEYS.agentParent }).catch(() => null);
  if (!parent) recs.push({ name, key: KEYS.agentParent, value: ROOT });
  if (!gen || gen === '1') recs.push({ name, key: KEYS.agentGeneration, value: '1' });
  recs.push({ name, key: KEYS.agentStatus, value: 'live' });
}
const r = await send(writeRecords(walletFor('PROVIDER_PK'), publicClient, ROOT, recs));
console.log(`${recs.length} fleet record(s) written · ${etherscan(r.transactionHash)}`);
