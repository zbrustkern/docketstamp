// Local-only browser fixture. A real stylesheet is held until DOMContentLoaded.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {waitForPageStyles,inspectDOM,assertNoOverflow,diagnostic} from './browser.mjs';
const browser=await chromium.launch({executablePath:process.env.DS_CHROME_PATH});
try {
 for(const width of [320,390,1280]){
  const page = await browser.newPage({javaScriptEnabled:false,viewport:{width,height:900}});
  let release;
  const pending=new Promise(resolve=>{release=resolve});
  await page.route('**/*',async route=>{
   if(route.request().url()==='https://fixture.invalid/cold.css'){
    await pending;
    return route.fulfill({contentType:'text/css',body:'main{max-width:100%}'});
   }
   return route.fulfill({contentType:'text/html',body:'<!doctype html><link rel="stylesheet" href="/cold.css"><main style="width:2000px">Cold stylesheet</main>'});
  });
  await page.goto('https://fixture.invalid/',{waitUntil:'domcontentloaded'});
  let settled=false;
  const ready=waitForPageStyles(page).then(()=>{settled=true});
  await new Promise(resolve=>setTimeout(resolve,150));
  assert.equal(settled,false);
  release();
  await ready;
  assertNoOverflow(await inspectDOM(page));
  await page.evaluate(()=>{document.querySelector('main').style.minWidth='2100px'});
  const wide=await inspectDOM(page);
  assert.throws(()=>assertNoOverflow(wide),e=>diagnostic(e,{width}).failureCode==='HORIZONTAL_OVERFLOW');
  await page.close();
  console.log(width,'delayed stylesheet, normal reflow and detected overflow passed');
 }
}finally{await browser.close()}
