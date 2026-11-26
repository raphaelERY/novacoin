import { describe, expect, it } from 'vitest';
import { CONFIG, nftId, sha256Hex, signTransaction, verifyTxSignature, type NftOp } from '@nova/shared';
import { Blockchain } from '../backend/src/core/blockchain';
import { TEST_CONFIG, mineOn, newNode, tx, wallet } from './helpers';

const cfg = { ...CONFIG, ...TEST_CONFIG };
const IMG = sha256Hex('image');
type W = ReturnType<typeof wallet>;
const op = (from: W, to: string, nft: NftOp, nonce: number) =>
  signTransaction({ from: from.address, to, amount: '0', fee: '1000', nonce, timestamp: Date.now(), nft }, from.privateKey);
const mint = (creator: W, edition: number, supply = 3, collection = 'Nova Genesis'): NftOp =>
  ({ op: 'mint', id: nftId(creator.address, collection, edition), collection, name: `Nova #${edition}`, image: IMG, edition, supply });

describe('NFT dans la blockchain', () => {
  it('création numérotée, propriété, transfert, revalidation de la chaîne', () => {
    const c = new Blockchain(cfg), shop = wallet(), alice = wallet(), bob = wallet();
    mineOn(c, shop.address);
    const m1 = mint(shop, 1);
    mineOn(c, shop.address, [op(shop, alice.address, m1, 0)]); // créé directement pour l'acheteuse
    expect(c.state.nfts.get(m1.id)).toMatchObject({ owner: alice.address, creator: shop.address, edition: 1, supply: 3, image: IMG });
    mineOn(c, alice.address); // frais pour alice
    mineOn(c, shop.address, [op(alice, bob.address, { op: 'transfer', id: m1.id }, 0)]);
    expect(c.state.nfts.get(m1.id)!.owner).toBe(bob.address);
    expect(() => c.validateChain(c.chain)).not.toThrow();
  });

  it('refuse les abus : doublon, faux identifiant, dépassement de collection, vol, montant, signature réutilisée', () => {
    const c = new Blockchain(cfg), shop = wallet(), alice = wallet(), thief = wallet();
    mineOn(c, shop.address); mineOn(c, thief.address);
    const m1 = mint(shop, 1);
    mineOn(c, shop.address, [op(shop, alice.address, m1, 0)]);
    const bad = (t: ReturnType<typeof op>, re: RegExp) => expect(() => mineOn(c, shop.address, [t])).toThrow(re);
    bad(op(shop, alice.address, m1, 1), /existe déjà/);
    bad(op(shop, alice.address, { ...mint(shop, 2), id: sha256Hex('x') }, 1), /Identifiant de NFT incorrect/);
    bad(op(shop, alice.address, mint(shop, 4), 1), /édition/); // édition 4 sur 3
    bad(op(shop, alice.address, mint(shop, 2, 10), 1), /limitée à 3/); // taille de collection modifiée
    bad(op(thief, thief.address === alice.address ? shop.address : shop.address, { op: 'transfer', id: m1.id }, 0), /ne possédez pas/);
    bad(op(thief, alice.address, mint(shop, 2), 0), /Identifiant de NFT incorrect/); // usurper la collection d'un autre créateur
    const withAmount = signTransaction({ from: shop.address, to: alice.address, amount: '5', fee: '1000', nonce: 1, timestamp: Date.now(), nft: mint(shop, 2) }, shop.privateKey);
    bad(withAmount, /montant 0/);
    // une signature de virement ne peut pas être recyclée en opération NFT
    const pay = tx(shop, alice.address, 1n, 1);
    expect(verifyTxSignature({ ...pay, amount: '0', nft: { op: 'transfer', id: m1.id } })).toBe(false);
    expect(() => mineOn(c, shop.address, [{ ...op(shop, alice.address, mint(shop, 2), 1), nft: { ...mint(shop, 2), name: '<script>' } }])).toThrow(/Hash/);
  });

  it('mempool : impossible de transférer deux fois le même NFT en attente', () => {
    const n = newNode(), shop = wallet(), alice = wallet(), bob = wallet();
    mineOn(n.chain, shop.address);
    const m1 = mint(shop, 1);
    mineOn(n.chain, shop.address, [op(shop, shop.address, m1, 0)]); // la boutique se le crée à elle-même
    n.submitTx(op(shop, alice.address, { op: 'transfer', id: m1.id }, 1));
    expect(() => n.submitTx(op(shop, bob.address, { op: 'transfer', id: m1.id }, 2))).toThrow(/ne possédez pas/);
    n.close();
  });
});
