import test from 'node:test';
import assert from 'node:assert/strict';
import { invoiceFilename, saveInvoice } from './downloadInvoice.mjs';

test('safe invoice filenames preserve readable Unicode and remove paths/control characters',()=>{
  assert.equal(invoiceFilename('Creator invoice 2026.pdf'),'Creator invoice 2026.pdf');
  assert.equal(invoiceFilename('भुगतान ₹.pdf'),'भुगतान ₹.pdf');
  assert.equal(invoiceFilename('C:\\unsafe\\invoice\r\n.pdf'),'invoice.pdf');
  assert.equal(invoiceFilename('..'),'invoice.pdf');
});
test('only a nonempty PDF blob can become a named local download, and URL is revoked',t=>{
  assert.throws(()=>saveInvoice(new Blob(['error'],{type:'application/json'}),'bad.pdf'),/Invalid invoice/);
  assert.throws(()=>saveInvoice(new Blob([],{type:'application/pdf'}),'empty.pdf'),/Invalid invoice/);
  const calls=[];
  const link={click(){calls.push('click')},remove(){calls.push('remove')}};
  t.mock.method(URL,'createObjectURL',()=>{calls.push('create');return 'blob:synthetic'});
  t.mock.method(URL,'revokeObjectURL',value=>calls.push('revoke:'+value));
  globalThis.document={createElement:()=>link,body:{append:()=>calls.push('append')}};
  globalThis.window={setTimeout(fn,ms){calls.push('delay:'+ms);fn()}};
  try{
    saveInvoice(new Blob(['%PDF-1.4'],{type:'application/pdf'}),'भुगतान.pdf');
    assert.equal(link.href,'blob:synthetic');assert.equal(link.download,'भुगतान.pdf');
    assert.deepEqual(calls,['create','append','click','remove','delay:30000','revoke:blob:synthetic']);
  }finally{delete globalThis.document;delete globalThis.window}
});
