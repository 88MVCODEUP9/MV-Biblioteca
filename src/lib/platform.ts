declare global { interface Window { Android?: object; ReactNativeWebView?: object } }

export function isInsideApp(): boolean {
  if (window.Android || window.ReactNativeWebView) return true;
  const ua = navigator.userAgent;
  if (ua.includes('MVBibliotecaApp')) return true;
  try {
    if (new URLSearchParams(location.search).get('app') === '1') sessionStorage.setItem('mv_app', '1');
    if (sessionStorage.getItem('mv_app')) return true;
  } catch { /* armazenamento bloqueado */ }
  // Último recurso: vale para QUALQUER WebView Android. Remova quando o app enviar o userAgent próprio.
  return ua.includes('; wv)');
}
