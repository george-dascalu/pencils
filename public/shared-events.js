// One live-event connection for all the tabs and windows of a browser (F0.23-71). Each tab had its
// own, and a browser gives one host six connections on HTTP/1.1: with six tabs open a seventh
// could not load, and no tab could save. The desktop app allows 20 item windows. The tab that
// holds the "pencils-events" lock keeps the connection and passes each message to the others; the
// next tab in line takes over when the holder closes. deliver gets { version, project }.
// shortcut: a hidden holder that the browser suspends (iPhone, iPad) leaves the other tabs to the
// 30-second check; take the lock with `steal` when a tab is shown if that delay matters.
export function sharedEvents(url, deliver) {
  const listen = (onData) => {
    const source = new EventSource(url);
    source.onmessage = (event) => onData(JSON.parse(event.data));
    return source;
  };
  if (!navigator.locks || typeof BroadcastChannel !== "function") {
    const own = listen(deliver);
    return { close: () => own.close() };
  }
  const channel = new BroadcastChannel("pencils-events"), waiting = new AbortController();
  let source = null, release = () => {};
  channel.onmessage = (event) => deliver(event.data);
  navigator.locks.request("pencils-events", { signal: waiting.signal }, () => new Promise((resolve) => {
    release = resolve;
    source = listen((data) => { deliver(data); channel.postMessage(data); });
  })).catch(() => {});
  return { close() { waiting.abort(); source?.close(); release(); channel.close(); } };
}
