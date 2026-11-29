// Public Firebase web configuration only (safe to publish). Never put service-account keys or provider secrets here.
export const config = Object.freeze({
  firebase: Object.freeze({
    enabled: true,
    apiKey: 'AIzaSyB2Bs3YCkDL4CLX_SrEasBfbxw7a0GPOf0',
    authDomain: 'ideas-b820b.firebaseapp.com',
    projectId: 'ideas-b820b',
    appId: '1:259175070156:web:21caedb8165a74af2e0569'
  }),
  googleEnabled: true,
  facebookEnabled: false,
  // Spark plan: no server-side analysis, storage, report downloads or institution management yet.
  analysisEnabled: false,
  reportDownloadsEnabled: false
});
