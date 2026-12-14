import { promises as fs } from 'node:fs';
import { createServer } from 'node:http';
import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import path from 'node:path';
import os from 'node:os';
import { randomUUID } from 'node:crypto';

// Launch without Playwright/CDP: synthetic Chromium focus cannot validate TSM.
if (process.platform !== 'darwin' || !process.argv[2]) throw new Error('Pass a signed macOS Shale executable');
const run = promisify(execFile), executable = path.resolve(process.argv[2]);
const scratch = await fs.mkdtemp('/tmp/.agents/shale-native-ime-');
const profile = path.join(scratch, 'profile'), vault = path.join(scratch, 'vault');
await fs.mkdir(path.join(profile, 'server-data'), { recursive: true }); await fs.mkdir(vault);
const macism = path.join(os.homedir(), '.local/bin/macism');
const initialSource = (await run(macism, [])).stdout.trim();
const split = process.argv.includes('--split');
const native = String.raw`
import ctypes,sys,time
ctypes.CDLL('/System/Library/Frameworks/AppKit.framework/AppKit')
lib=ctypes.CDLL('/usr/lib/libobjc.A.dylib')
lib.objc_getClass.restype=ctypes.c_void_p;lib.objc_getClass.argtypes=[ctypes.c_char_p]
lib.sel_registerName.restype=ctypes.c_void_p;lib.sel_registerName.argtypes=[ctypes.c_char_p]
ptr=ctypes.c_void_p;sel=lambda s:lib.sel_registerName(s.encode())
send=ctypes.CFUNCTYPE(ptr,ptr,ptr)(('objc_msgSend',lib))
number=ctypes.CFUNCTYPE(ctypes.c_int,ptr,ptr)(('objc_msgSend',lib))
workspace=send(lib.objc_getClass(b'NSWorkspace'),sel('sharedWorkspace'))
front=lambda:number(send(workspace,sel('frontmostApplication')),sel('processIdentifier'))
if sys.argv[1]=='front':print(front());sys.exit()
pid=int(sys.argv[2])
if sys.argv[1]=='activate':
 app=ctypes.CFUNCTYPE(ptr,ptr,ptr,ctypes.c_int)(('objc_msgSend',lib))(lib.objc_getClass(b'NSRunningApplication'),sel('runningApplicationWithProcessIdentifier:'),pid)
 ok=ctypes.CFUNCTYPE(ctypes.c_bool,ptr,ptr,ctypes.c_ulong)(('objc_msgSend',lib))(app,sel('activateWithOptions:'),2)

 for _ in range(20):
  if front()==pid:break
  time.sleep(.05)
 print(ok,front());sys.exit()
if front()!=pid:raise RuntimeError('Test window lost native foreground before OS key injection')
api=ctypes.CDLL('/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices')
api.CGEventCreateKeyboardEvent.restype=ptr;api.CGEventCreateKeyboardEvent.argtypes=[ptr,ctypes.c_ushort,ctypes.c_bool]
api.CGEventPost.argtypes=[ctypes.c_uint,ptr]
cf=ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation');cf.CFRelease.argtypes=[ptr]
if sys.argv[1] in ['click','left','right']:
 class Point(ctypes.Structure):_fields_=[('x',ctypes.c_double),('y',ctypes.c_double)]
 class Size(ctypes.Structure):_fields_=[('width',ctypes.c_double),('height',ctypes.c_double)]
 class Rect(ctypes.Structure):_fields_=[('origin',Point),('size',Size)]
 api.CGWindowListCopyWindowInfo.argtypes=[ctypes.c_uint,ctypes.c_uint];api.CGWindowListCopyWindowInfo.restype=ptr
 cf.CFArrayGetCount.argtypes=[ptr];cf.CFArrayGetCount.restype=ctypes.c_long
 cf.CFArrayGetValueAtIndex.argtypes=[ptr,ctypes.c_long];cf.CFArrayGetValueAtIndex.restype=ptr
 cf.CFStringCreateWithCString.argtypes=[ptr,ctypes.c_char_p,ctypes.c_uint];cf.CFStringCreateWithCString.restype=ptr
 cf.CFDictionaryGetValue.argtypes=[ptr,ptr];cf.CFDictionaryGetValue.restype=ptr
 cf.CFNumberGetValue.argtypes=[ptr,ctypes.c_int,ptr]
 api.CGRectMakeWithDictionaryRepresentation.argtypes=[ptr,ctypes.POINTER(Rect)]
 key=lambda x:cf.CFStringCreateWithCString(None,x.encode(),0x08000100)
 owner,bounds=key('kCGWindowOwnerPID'),key('kCGWindowBounds');windows=api.CGWindowListCopyWindowInfo(1,0);boxes=[]
 for i in range(cf.CFArrayGetCount(windows)):
  item=cf.CFArrayGetValueAtIndex(windows,i);value=ctypes.c_int()
  cf.CFNumberGetValue(cf.CFDictionaryGetValue(item,owner),9,ctypes.byref(value))
  if value.value==pid:
   rect=Rect();api.CGRectMakeWithDictionaryRepresentation(cf.CFDictionaryGetValue(item,bounds),ctypes.byref(rect));boxes.append(rect)
 rect=max(boxes,key=lambda r:r.size.width*r.size.height);point=Point(rect.origin.x+rect.size.width*{"left":.27,"right":.74}.get(sys.argv[1],.5),rect.origin.y+rect.size.height/2)
 api.CGEventCreateMouseEvent.argtypes=[ptr,ctypes.c_uint,Point,ctypes.c_uint];api.CGEventCreateMouseEvent.restype=ptr
 for kind in [5,1,2]:
  event=api.CGEventCreateMouseEvent(None,kind,point,0);api.CGEventPost(0,event);cf.CFRelease(event);time.sleep(.05)
 print(point.x,point.y);sys.exit()
shortcuts={'focus-right':(7,1<<19),'focus-left':(6,1<<19),'next':(7,(1<<19)|(1<<17)),'prev':(6,(1<<19)|(1<<17))}
key,flags=shortcuts.get(sys.argv[1],(None,0))
api.CGEventSetFlags.argtypes=[ptr,ctypes.c_ulonglong]
for key in [key] if flags else [45,34,4,0,31,49]:
 if front()!=pid:raise RuntimeError('Lost foreground during OS input')
 for down in [True,False]:
  event=api.CGEventCreateKeyboardEvent(None,key,down)
  api.CGEventSetFlags(event,flags if down else 0)
  api.CGEventPost(0,event);cf.CFRelease(event);time.sleep(.035)
`;
const system = async (action, pid) => (await run('python3', ['-c', native, action, ...(pid ? [String(pid)] : [])], { timeout: 10000 })).stdout.trim();
const previous = Number(await system('front'));
let phase = 0, snapshot, child, output = '';
const pages = new Map();
const server = createServer(async (req, res) => {
  if (req.url === '/state' && req.method === 'POST') {
    let body = ''; for await (const chunk of req) body += chunk;
    snapshot = JSON.parse(body);
    if (split) pages.set(snapshot.page, snapshot);
    res.end('ok'); return;
  }
  if (split) {
    res.writeHead(200, { 'Content-Type': 'text/html' }).end(`<!doctype html><title>Split test</title>
      <style>body{margin:0}textarea{width:100vw;height:100vh;box-sizing:border-box}</style>
      <textarea></textarea><script>
        const field=document.querySelector('textarea');let compositions=0;
        function report(){fetch('/state',{method:'POST',body:JSON.stringify({
          page:location.pathname,focused:document.activeElement===field && document.hasFocus(),
          value:field.value,compositions})})}
        field.addEventListener('compositionstart',()=>compositions++);
        for(const name of ['input','focus','blur']) window.addEventListener(name,()=>setTimeout(report,10),true);
        report();
      </script>`);
    return;
  }
  if (req.url === '/control') { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ phase })); return; }
  res.setHeader('Content-Type', 'text/html'); res.end(`<!doctype html><title>Shale native IME acceptance</title>
    <style>body{margin:0;height:95vh;display:grid;place-items:center}input{font-size:25px;width:600px;height:180px}</style><input id="field" aria-label="Native IME field"><script>
    const field=document.querySelector('#field');let phase=-1,compositions=0;
    const report=()=>fetch('/state',{method:'POST',body:JSON.stringify({phase,compositions,value:field.value,focused:document.activeElement===field,documentFocus:document.hasFocus()})});
    field.addEventListener('compositionstart',()=>{compositions++;report()});field.addEventListener('input',report);field.addEventListener('focus',report);
    window.addEventListener('focus',()=>setTimeout(()=>{field.focus();report()},100));
    setInterval(async()=>{const next=await(await fetch('/control')).json();if(next.phase!==phase){phase=next.phase;field.value='';compositions=0;field.blur();report()}},50);
    </script>`);
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}`;
const id = `webviewer://${randomUUID()}`;
await fs.writeFile(path.join(profile, 'desktop-config.json'), JSON.stringify({ vaultPath: vault, trustedPlugins: false }));
if (split) {
  await fs.mkdir(path.join(vault, '.shale'));
  await fs.writeFile(path.join(vault, 'Note.md'), 'sample note\n');
  await fs.writeFile(path.join(vault, '.shale/hotkeys.jsonc'), JSON.stringify({ version: 1, bindings: {
    'editor:focus-right': [{ modifiers: ['Alt'], key: 'X' }],
    'editor:focus-left': [{ modifiers: ['Alt'], key: 'Z' }],
    'workspace:swap-group-next': [{ modifiers: ['Alt','Shift'], key: 'X' }],
    'workspace:swap-group-previous': [{ modifiers: ['Alt','Shift'], key: 'Z' }],
  } }));
  await fs.writeFile(path.join(profile, 'server-data/uistate.json'), JSON.stringify({
    tabs: [{ path: id, title: 'A', webUrl: origin + '/A' }, { path: 'Note.md', title: 'Note' },
      ...['B', 'C'].map(title => ({ path: 'webviewer://' + randomUUID(), title, webUrl: origin + '/' + title }))]
      .map((tab, groupOrder) => ({ ...tab, groupOrder, groupColor: 'red' })),
    activePath: id, splitPath: 'Note.md', splitDirection: 'right', leftOpen: false, rightOpen: false,
  }));
} else await fs.writeFile(path.join(profile, 'server-data/uistate.json'), JSON.stringify({ tabs: [{ path: id, title: 'Native IME', webUrl: origin }], activePath: id }));
const waitFor = async (predicate, message, timeout = 15000) => {
  const until = Date.now() + timeout;
  while (Date.now() < until) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 100)); }
  throw new Error(message + ': ' + JSON.stringify(snapshot));
};
const checks = [];
try {
  const env = { ...process.env }; delete env.ELECTRON_RUN_AS_NODE;
  child = spawn(executable, [`--user-data-dir=${profile}`, '--use-mock-keychain'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  child.stdout.on('data', value => { output = (output + value).slice(-8000); }); child.stderr.on('data', value => { output = (output + value).slice(-8000); });
  await waitFor(() => snapshot, 'Guest did not load', 60000);
  if (split) {
    await system('activate', child.pid);
    await run('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${child.pid}) to true`]);
    const act = async action => { await system(action, child.pid); await new Promise(resolve => setTimeout(resolve, 320)); };
    const type = async (name, round) => {
      await waitFor(() => pages.get(name)?.focused, 'Missing input focus on ' + name, 4000);
      await act('keys');
      await waitFor(() => pages.get(name)?.value === '你好'.repeat(round) && pages.get(name).compositions === round,
        'Failed Chinese composition on ' + name, 4000);
      checks.push({ name, round });
    };
    await act('left');
    await run(macism, ['im.rime.inputmethod.Squirrel.Hans'], { timeout: 5000 });
    await new Promise(resolve => setTimeout(resolve, 800));
    await type('/A', 1);
    await act('focus-right'); await act('next'); // Note -> B
    await waitFor(() => pages.has('/B'), 'B did not open');
    await act('right'); await type('/B', 1);
    await act('next'); await waitFor(() => pages.has('/C'), 'C did not open');
    await act('right'); await type('/C', 1);
    await act('prev'); await type('/B', 2); // C -> retained B
    await act('next'); await type('/C', 2);
    await act('next'); await type('/A', 2); // Both visible, swap in place
    await act('next'); await act('prev'); await type('/A', 3); // A -> Note -> A
    await act('focus-left'); await type('/C', 3);
    if (await fs.readFile(path.join(vault, 'Note.md'), 'utf8') !== 'sample note\n') throw new Error('Unexpected note edit');
  } else for (phase = 1; phase <= 3; phase++) {
    await system('activate', previous);
    await waitFor(() => snapshot?.phase === phase && !snapshot.focused, 'Guest did not prepare its body-first focus');
    await system('activate', child.pid);
    await run('osascript', ['-e', `tell application "System Events" to set frontmost of (first process whose unix id is ${child.pid}) to true`]);
    await system('click', child.pid);
    await waitFor(() => snapshot?.phase === phase && snapshot.focused && snapshot.documentFocus, 'Editable did not regain native focus');
    await run(macism, ['im.rime.inputmethod.Squirrel.Hans'], { timeout: 5000 });
    await new Promise(resolve => setTimeout(resolve, 800));
    await system('keys', child.pid);
    await waitFor(() => snapshot?.value === '你好' && snapshot.compositions > 0, 'OS keys did not compose Chinese');
    checks.push({ phase, composedChinese: true, compositions: snapshot.compositions });
  }
  // The user switches to a different application before reporting a failure.
  await system('activate', previous);
  if (Number(await system('front')) === child.pid) throw new Error('Test guest remained foreground');
  const diagnostic = path.join(profile, 'logs', 'ime.json');
  child.kill('SIGUSR2');
  let summary;
  for (let i = 0; i < 40 && !summary; i++) {
    try { summary = JSON.parse(await fs.readFile(diagnostic, 'utf8')); }
    catch { await new Promise(resolve => setTimeout(resolve, 50)); }
  }
  const events = summary?.events.filter(entry => entry.area === 'web') ?? [];
  const count = event => events.filter(entry => entry.event === event).reduce((total, entry) => total + entry.count, 0);
  if (split && new Set(events.filter(e => e.event === 'composition-start').map(e => e.guest)).size !== 3)
    throw new Error('Missing per-guest composition history');
  if (!count('ready') || count('composition-start') < 3 || count('probe-error') ||
      JSON.stringify(summary).includes('你好')) throw new Error('Unexpected IME diagnostics ' + JSON.stringify(summary));
  const receipt = { contextReady: count('ready'), repairs: count('repair'), starts: count('composition-start'), executable, isolatedProfile: true, cdp: false, keys: 'CGEvent HID tap', checks };
  if (process.env.SHALE_IME_OUTPUT) await fs.writeFile(process.env.SHALE_IME_OUTPUT, JSON.stringify(receipt, null, 2));
  console.log(split ? 'PASS native split shortcuts and Chinese composition' : 'PASS native guest Chinese composition after body-first window focus', JSON.stringify(receipt));
} catch (error) {
  console.error(output);
  if (child?.exitCode === null && split) {
    child.kill('SIGUSR2');
    await new Promise(resolve => setTimeout(resolve, 500));
    const summary = JSON.parse(await fs.readFile(path.join(profile, 'logs/ime.json'), 'utf8'));
    console.error([...pages], checks, summary.events.map(e => [e.time - summary.events[0].time, e.guest ?? e.area, e.event, e.count].join('/')).join(' '));
  }
  throw new Error(error.stderr || error.message);
}
finally {
  if (child?.exitCode === null) {
    child.kill('SIGTERM'); await Promise.race([new Promise(resolve => child.once('exit', resolve)), new Promise(resolve => setTimeout(resolve, 5000))]);
    if (child.exitCode === null) child.kill('SIGKILL');
  }
  await run(macism, [initialSource], { timeout: 5000 }).catch(() => {});
  await system('activate', previous).catch(() => {});
  await new Promise(resolve => server.close(resolve));
  await fs.rm(scratch, { recursive: true, force: true });
}
