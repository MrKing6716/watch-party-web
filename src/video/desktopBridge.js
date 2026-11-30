export function getDesktopBridge() {
  return typeof window === 'undefined' ? undefined : window.watchPartyDesktop;
}
