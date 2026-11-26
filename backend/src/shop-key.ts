/** Génère la clé de la boutique NFT (à mettre dans SHOP_PRIVATE_KEY chez l'hébergeur). Usage : npm run shop:key */
import { keyPairFromMnemonic, newMnemonic } from '@nova/shared';

const kp = keyPairFromMnemonic(newMnemonic());
console.log('Clé de la boutique NovaCoin (à garder secrète, à coller dans Render → Environment) :\n');
console.log(`  SHOP_PRIVATE_KEY = ${kp.privateKey}\n`);
console.log(`Adresse de la boutique : ${kp.address}`);
console.log('Envoyez-lui quelques NVC (ex. 10) : ils servent à payer les frais de création des NFT.');
