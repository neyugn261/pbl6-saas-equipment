// Headless browser E2E against the real locally started Web/Gateway/services.
// Uses Chrome DevTools Protocol and an isolated temporary profile; no user browser data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const net = require("node:net");
const { spawn } = require("node:child_process");
const { createRequire } = require("node:module");
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function port() {
  const s = net.createServer();
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  const p = s.address().port;
  await new Promise((r) => s.close(r));
  return p;
}
module.exports = async function ({
  root,
  ports,
  tenantCode,
  password,
  email,
  customerEmail,
  registrationId,
  handoverId,
  customerId,
  outDir,
}) {
  const webPort = await port(),
    debugPort = await port(),
    req = createRequire(path.join(root, "apps/web/package.json"));
  const vite = path.join(
    path.dirname(req.resolve("vite/package.json")),
    "bin/vite.js",
  );
  const web = spawn(
    process.execPath,
    [vite, "preview", "--host", "127.0.0.1", "--port", String(webPort), "--strictPort"],
    {
      cwd: path.join(root, "apps/web"),
      env: {
        ...process.env,
        GATEWAY_PROXY_TARGET: `http://127.0.0.1:${ports.gateway}`,
      },
      stdio: "ignore",
      windowsHide: true,
    },
  );
  const executable =
    process.env.HUY_BROWSER_EXECUTABLE ||
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe";
  assert.ok(
    fs.existsSync(executable),
    "Set HUY_BROWSER_EXECUTABLE to an installed Chromium browser",
  );
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "pbl6-huy-e2e-"));
  const browser = spawn(
    executable,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-first-run",
      "--no-default-browser-check",
      `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${profile}`,
      "about:blank",
    ],
    {
      stdio: [
        "ignore",
        "ignore",
        fs.openSync(path.join(outDir, "browser-stderr.log"), "w"),
      ],
      windowsHide: true,
    },
  );
  let ws;
  const phase = name => {fs.appendFileSync(path.join(outDir,'browser-steps.log'),new Date().toISOString()+' '+name+'\n');console.log('BROWSER',name);};
  phase('start production Web preview');
  fs.writeFileSync(
    path.join(outDir, "browser-process.json"),
    JSON.stringify({
      webPid: web.pid,
      browserPid: browser.pid,
      webPort,
      debugPort,
      profile,
    }),
  );
  try {
    for (let i = 0; i < 100; i++) {
      if (
        await fetch(`http://127.0.0.1:${webPort}`)
          .then((r) => r.ok)
          .catch(() => false)
      )
        break;
      await delay(100);
    }
    let target;
    for (let i = 0; i < 100; i++) {
      target = await fetch(`http://127.0.0.1:${debugPort}/json/list`)
        .then((r) => r.json())
        .then((rows) => rows.find((r) => r.type === "page"))
        .catch(() => null);
      if (target) break;
      await delay(100);
    }
    assert.ok(target, "Headless Chromium did not expose a page");
    console.log("BROWSER connecting CDP", debugPort);
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(Error("CDP WebSocket connection timed out")),
        10000,
      );
      ws.onopen = () => {
        clearTimeout(timer);
        resolve();
      };
      ws.onerror = (event) => {
        clearTimeout(timer);
        reject(Error("CDP WebSocket connection failed"));
      };
    });
    let id = 0;
    const pending = new Map(),
      exceptions = [];
    ws.onmessage = (event) => {
      const value = JSON.parse(event.data);
      if (value.method === "Runtime.exceptionThrown")
        exceptions.push(value.params.exceptionDetails.text);
      if (value.id) {
        const item = pending.get(value.id);
        if (item) {
          pending.delete(value.id);
          clearTimeout(item.timer);
          value.error
            ? item.reject(Error(JSON.stringify(value.error)))
            : item.resolve(value.result);
        }
      }
    };
    const send = (method, params = {}) =>
      new Promise((resolve, reject) => {
        const key = ++id;
        const timer = setTimeout(() => {
          pending.delete(key);
          reject(Error("CDP timeout: " + method));
        }, 15000);
        pending.set(key, { resolve, reject, timer });
        ws.send(JSON.stringify({ id: key, method, params }));
      });
    const evaluate = async (expression) => {
      const result = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails)
        throw Error(
          result.exceptionDetails.text +
            ": " +
            result.exceptionDetails.exception?.description,
        );
      return result.result?.value;
    };
    const until = async (expression, message) => {
      for (let i = 0; i < 120; i++) {
        if (await evaluate(`Boolean(${expression})`)) return;
        await delay(100);
      }
      throw Error(
        message +
          ": " +
          (await evaluate("document.body.innerText.slice(0,4000)")),
      );
    };
    await send("Runtime.enable");
    await send("Page.enable");
    const navigate = async (path) => {
      await send("Page.navigate", {
        url: `http://127.0.0.1:${webPort}${path}`,
      });
      await until(
        `location.pathname===${JSON.stringify(path.split("?")[0])} && document.readyState==='complete' && document.querySelector('#root')?.children.length>0`,
        "Web did not render",
      );
    };
    const fill = async (selector, value) => {
      await evaluate(
        `(()=>{const input=document.querySelector(${JSON.stringify(selector)});if(!input)throw Error('Missing input');const setter=Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input),'value').set;setter.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}));})()`,
      );
    };
    const login = async (account) => {
      await navigate("/login");
      await until(
        "document.querySelector('input[type=password]')",
        "Login form absent",
      );
      const inputs = await evaluate(
        "[...document.querySelectorAll('form input')].map(i=>({type:i.type,name:i.name,id:i.id}))",
      );
      assert.ok(
        inputs.length >= 3,
        "Expected tenant/email/password login inputs",
      );
      await fill("form input:nth-of-type(1)", tenantCode).catch(async () => {});
      // Select by type and label-independent DOM order inside the actual form.
      await evaluate(
        `(()=>{const fields=[...document.querySelectorAll('form input')].filter(i=>['text','email','password'].includes(i.type));for(const [index,value] of ${JSON.stringify([tenantCode, email, password])}.entries()){const input=fields[index];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,value);input.dispatchEvent(new Event('input',{bubbles:true}));}})()`,
      );
      if (account !== email) await fill("form input[type=email]", account);
      await evaluate("document.querySelector('form').requestSubmit()");
      await until("!location.pathname.includes('login')", "Login failed");
    };
    console.log("BROWSER real staff login");
    await login(email);
    await navigate(`/app/equipment-registrations/${registrationId}`);
    await until(
      "document.body.innerText.includes('Tiếp nhận theo chứng từ bên bán')",
      "Seller intake panel absent",
    );
    await send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 1000,
      deviceScaleFactor: 1,
      mobile: false,
    });
    fs.writeFileSync(
      path.join(outDir, "staff-seller-intake.png"),
      Buffer.from(
        (
          await send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
          })
        ).data,
        "base64",
      ),
    );
    await navigate("/app/equipment-registrations");
    const click = async label => evaluate(`(()=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim().startsWith(${JSON.stringify(label)}));if(!button||button.disabled)throw Error('Missing enabled button: '+${JSON.stringify(label)});button.click();return true;})()`);
    await until("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Nhập lô CSV / XLSX'))",'Import button absent');
    await click('Nhập lô CSV / XLSX');
    await until("document.querySelector('dialog.bulk-import-dialog[open]')",'Bulk workbook dialog absent');
    await send('Page.setDownloadBehavior',{behavior:'allow',downloadPath:outDir});
    await click('Tải mẫu XLSX');
    const ts=req('typescript'), compiled=ts.transpileModule(fs.readFileSync(path.join(root,'apps/web/src/features/equipment/spreadsheet.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2023}}).outputText;
    const spreadsheet={};new Function('exports',compiled)(spreadsheet);
    const workbookBase64=(()=>{
      const customers=[0,1].map(i=>({customerCode:'C'+i,customerName:'Buyer '+i,siteCode:'S'+i,siteName:'Site '+i,siteAddress:'Address '+i}));
      const equipment=[0,1,2].map(i=>({documentNo:'BROWSER-DOC',customerCode:'C'+(i%2),siteCode:'S'+(i%2),manufacturerCode:'MFG',categoryCode:'CAT',modelCode:'MODEL',assetCode:'BROWSER-'+i,serialNumber:i===2?'':'00000BROWSER'+i,deliveryMethod:i===0?'CUSTOMER_SITE':'STORE',actualHandoverDate:'2026-11-01',warrantyStatus:'NO',maintenanceStatus:'NO'}));
      const sheets=[{name:'Khách hàng và cơ sở',headers:Object.keys(customers[0]),rows:customers},{name:'Thiết bị bàn giao',headers:Object.keys(equipment[0]),rows:equipment},{name:'Điều khoản dịch vụ',headers:['policyCode','policyVersion','serviceType'],rows:[]}];
      return Buffer.from(spreadsheet.makeXlsxWorkbook(sheets)).toString('base64');})();
    phase('upload XLSX');
    await evaluate(`(()=>{const bytes=Uint8Array.from(atob(${JSON.stringify(workbookBase64)}),c=>c.charCodeAt(0));const file=new File([bytes],'browser-acceptance.xlsx',{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),transfer=new DataTransfer();transfer.items.add(file);const input=document.querySelector('input[type=file]');input.files=transfer.files;input.dispatchEvent(new Event('change',{bubbles:true}));return true;
    })()`);
    await until("document.body.innerText.includes('browser-acceptance.xlsx') && document.body.innerText.includes('3 dòng thiết bị')",'Workbook upload not parsed');
    phase('preview XLSX');await click('Kiểm tra danh sách');
    await until("[...document.querySelectorAll('button')].some(b=>b.textContent.includes('Xác nhận 2 dòng hợp lệ')&&!b.disabled)",'Partial workbook preview absent');
    phase('confirm valid XLSX rows');await click('Xác nhận 2 dòng hợp lệ');
    await until("document.body.innerText.includes('Đã đối chiếu 2 hồ sơ')",'Valid workbook rows were not imported');
    assert.ok(await evaluate("document.body.innerText.includes('serialNumber')"),'Invalid row diagnostics disappeared');
    fs.writeFileSync(path.join(outDir,'workbook-partial.png'),Buffer.from((await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true})).data,'base64'));
    const browserRegistration=await evaluate("[...document.querySelectorAll('dialog[open] a')].find(a=>a.textContent.includes('BROWSER-0')&&a.href.includes('equipment-registrations/'))?.getAttribute('href')");
    assert.ok(browserRegistration,'Imported registration link absent');
    await evaluate("document.querySelector('dialog.bulk-import-dialog[open] button[aria-label=Đóng]').click()");
    await until("!document.querySelector('dialog.bulk-import-dialog[open]')",'Import dialog did not close');
    await evaluate("document.querySelector('.registration-after-sales summary').click()");
    await until("document.querySelector('select[aria-label=\"Khách nhận phiếu\"] option[value=\""+customerId+"\"]')",'Receipt customer not loaded');
    await fill('select[aria-label="Khách nhận phiếu"]',customerId);
    await click('Xuất phiếu HTML');
    await navigate(browserRegistration);
    await until("document.body.innerText.includes('Tiếp nhận theo chứng từ bên bán')",'Imported browser registration absent');
    await evaluate(`(()=>{for(const [label,value] of [['Bên giao','Seller browser'],['Lý do và căn cứ','Browser checked original document']]){const node=[...document.querySelectorAll('label')].find(el=>el.textContent.startsWith(label))?.querySelector('input,textarea');if(!node)throw Error('Missing '+label);Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node),'value').set.call(node,value);node.dispatchEvent(new Event('input',{bubbles:true}));}return true;})()`);
    await click('Xác nhận căn cứ theo chứng từ');
    await until("document.body.innerText.includes('Chờ Customer Admin xác nhận')",'Browser submission did not wait for customer');
    const pendingHandover=await evaluate("[...document.querySelectorAll('a')].find(a=>a.textContent.includes('Xem snapshot bàn giao'))?.getAttribute('href')?.split('/').pop()");
    assert.ok(pendingHandover,'Pending handover link absent');
    await evaluate("sessionStorage.clear()");
    await send("Network.clearBrowserCookies");
    console.log("BROWSER real customer login");
    await login(customerEmail);
    await navigate(`/portal/equipment-handovers/${pendingHandover}`);
    await until(
      "document.body.innerText.includes('Quyền lợi theo serial và chứng từ đã gửi')",
      "Customer immutable snapshot absent",
    );
    fs.writeFileSync(
      path.join(outDir, "customer-seller-snapshot.png"),
      Buffer.from(
        (
          await send("Page.captureScreenshot", {
            format: "png",
            captureBeyondViewport: true,
          })
        ).data,
        "base64",
      ),
    );
    await click('Chấp thuận');
    await until("document.querySelector('dialog[open]')",'Customer confirmation dialog absent');
    await evaluate("document.querySelector('dialog[open] form').requestSubmit()");
    await until("!document.querySelector('dialog[open]') && ![...document.querySelectorAll('button')].some(b=>b.textContent.trim()==='Chấp thuận')",'Customer acceptance did not commit');
    for(let attempt=0;attempt<40;attempt++){if(fs.readdirSync(outDir).some(name=>name.startsWith('phieu-ban-giao-')&&name.endsWith('.html')))break;await delay(100);}
    assert.ok(fs.readdirSync(outDir).some(name=>name.startsWith('phieu-ban-giao-')&&name.endsWith('.html')),'Receipt was not downloaded');
    assert.ok(fs.existsSync(path.join(outDir,'mau-nhap-ban-giao.xlsx')),'Template was not downloaded');
    assert.equal(
      exceptions.length,
      0,
      "Unexpected browser exceptions: " + exceptions.join("; "),
    );
    const result = {
      result: "PASS",
      browser: "Chromium CDP isolated profile",
      checks: [
        "real login",
        "download real three-sheet XLSX template",
        "upload/preview/partial confirm real XLSX with two customers and one invalid serial",
        "submit imported receipt and Customer Admin accepts through UI",
        "download separate customer receipt HTML",
        "staff imported registration rendering",
        "same-origin task/receipt APIs",
        "customer immutable sent snapshot",
      ],
      screenshots: ["staff-seller-intake.png", "workbook-partial.png", "customer-seller-snapshot.png"],
    };
    fs.writeFileSync(
      path.join(outDir, "browser.json"),
      JSON.stringify(result, null, 2),
    );
    console.log("PASS browser live", JSON.stringify(result));
  } finally {
    if (ws && ws.readyState===1) { try {ws.send(JSON.stringify({id:999999,method:'Browser.close'}));await delay(500);}catch{} }
    if (ws) ws.close();
    browser.kill();
    web.kill();
  }
};
