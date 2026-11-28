import { db } from '../src/lib/firebase';
import { collection, query, where, getDocs, doc, getDoc } from 'firebase/firestore';

async function run() {
  const clientsSnap = await getDocs(collection(db, 'clients'));
  let targetClient: any = null;
  clientsSnap.forEach(d => {
    const data = d.data();
    const uname = (data.username || '').toLowerCase().replace('@', '');
    if (uname === 'elias' || d.id === 'elias') {
      targetClient = { id: d.id, ...data };
    }
  });

  console.log('=== TARGET CLIENT FULL RAW ===');
  console.log(JSON.stringify(targetClient, null, 2));

  console.log('=== POINT TRANSACTIONS RAW (FIRST 5) ===');
  const txSnap = await getDocs(query(collection(db, 'point_transactions'), where('clientId', '==', targetClient.id)));
  const txList: any[] = [];
  txSnap.forEach(d => {
    txList.push({ id: d.id, ...d.data() });
  });

  txList.sort((a, b) => {
    const tA = new Date(a.createdAt || a.date || 0).getTime();
    const tB = new Date(b.createdAt || b.date || 0).getTime();
    return tA - tB;
  });

  txList.forEach((tx, idx) => {
    console.log(`\n--- TX #${idx+1} (${tx.id}) ---`);
    console.log(JSON.stringify(tx, null, 2));
  });

  process.exit(0);
}

run().catch(e => { console.error(e); process.exit(1); });
