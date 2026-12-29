// One live-event connection for all the tabs and windows of a browser (F0.23-71). Each tab had its
// own, and a browser gives one host six connections on HTTP/1.1: with six tabs open a seventh
// could not load, and no tab could save. The desktop app allows 20 item windows. The tab that
// holds the "pencils-events" lock keeps the connection and passes each message to the others; the
// next tab in line takes over when the holder closes. deliver gets { version, project }.
const NAME = "pencils-events";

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
  const channel = new BroadcastChannel(NAME);
  let source = null, release = null, waiting = false, closed = false;
  channel.onmessage = (event) => deliver(event.data);
  const drop = () => {
    source?.close();
    source = null;
    release?.();
  };
  const take = (steal) => {
    if (closed || (waiting && !steal)) return;
    if (!steal) waiting = true;
    navigator.locks.request(NAME, steal ? { steal: true } : {}, () => {
      if (!steal) waiting = false;
      if (closed) return null;
      return new Promise((resolve) => {
        release = resolve;
        source = listen((data) => { deliver(data); channel.postMessage(data); });
      });
      // Another tab took the connection: wait in line again.
    }).catch(() => { drop(); take(false); });
  };
  // A tab that is shown takes the connection: the browser can suspend a hidden holder (iPhone,
  // iPad), which then passes nothing on.
  const shown = () => { if (!document.hidden && !source) take(true); };
  document.addEventListener("visibilitychange", shown);
  take(false);
  return {
    close() {
      closed = true;
      document.removeEventListener("visibilitychange", shown);
      drop();
      channel.close();
    },
  };
}
