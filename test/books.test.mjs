import test from 'node:test'
import assert from 'node:assert/strict'
import {openRegister} from '../server/register.mjs'
import {backupOptions,startBackups} from '../server/backups.mjs'
import {seed} from '../src/seed.js'
import {balance} from '../src/ledger.js'
import {mkdtempSync,readdirSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
test('purchase, repayment, rollback, snapshot restore',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'cashier-'))
 const file=join(dir,'shop.sqlite')
 const db=openRegister(file,seed)
 const opts=backupOptions(file,'dist')
 const auto=await startBackups(file,opts)
 const party=randomUUID()
 const add=(kind,fields)=>db.journal({kind,id:randomUUID(),note:'',party,...fields})
 add('supplier',{id:party,name:'A'})
 add('purchase',{qty:2,cost:400,product:seed[0].id})
 add('payment',{amount:300})
 assert.throws(()=>add('payment',{amount:501}))
 assert.equal(db.state().products[0].stock,seed[0].stock+2)
 assert.equal(balance(db.state().ledger,party),500)
 assert.equal(db.state({role:'cashier',id:'a'}).ledger,undefined)
 db.close()
 await auto.stop()
 const snapshot=openRegister(join(opts.directory,readdirSync(opts.directory).sort().at(-1)))
 assert.equal(balance(snapshot.state().ledger,party),500)
 snapshot.close()
 rmSync(dir,{recursive:true,force:true})
})
