import {lockStorage,pilotStorage} from "./pilot-config.js";
import {snapshot} from "./pilot-snapshot.js";

try {
  const storage=pilotStorage();
  const lock=lockStorage(storage.data);
  try {
    const destination=await snapshot(storage,lock,process.argv[2]);
    console.log(`Backup concluído: ${destination}`);
  } finally {lock.release();}
} catch(error) {
  console.error(`Backup não concluído: ${error.message}`);
  process.exitCode=1;
}
