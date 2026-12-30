import { configuration } from '../src/config.js';
import { database } from '../src/db.js';
import { warmMenuImages } from '../src/menu-images.js';
const db=await database(configuration());
try {console.log(JSON.stringify(await warmMenuImages(db)));}finally{await db.close();}
