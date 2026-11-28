export { startEgressProxy, type EgressProxy, type ProxyOptions } from './proxy';
export { runJourney, describeStep, describeLocator, cleanError, joinUrl, type StepEvent, type RunOutcome, type RunStatus, type StepStatus } from './engine';
export { toPlaywrightTest, toBugReport, type ReportInput } from './export';
export { encryptSecret, decryptSecret } from './secrets';

/** Chromium flags for running untrusted pages: no WebRTC leaks around the proxy, no QUIC, no background chatter. */
export const BROWSER_ARGS = [
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--disable-quic',
  '--disable-background-networking',
  '--disable-component-update',
  '--disable-sync',
  '--no-first-run',
];
