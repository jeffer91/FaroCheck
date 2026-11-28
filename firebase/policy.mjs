// Shared planning contracts; authoritative writes require a trusted transaction server.
export function validateFirebaseConfig(c){if(c?.enabled!==true)return null;if(typeof c.projectId!=="string"||!/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(c.projectId)||c.authDomain!==c.projectId+".firebaseapp.com"||typeof c.apiKey!=="string"||!/^AIza[A-Za-z0-9_-]{20,60}$/.test(c.apiKey)||typeof c.appId!=="string"||!/^1:\d+:web:[a-f0-9]+$/.test(c.appId))throw Error("invalid public Firebase config");return {projectId:c.projectId,authDomain:c.authDomain,apiKey:c.apiKey,appId:c.appId};}

export function freePeriod(iso){const date=new Date(iso);if(!Number.isFinite(date.getTime()))throw Error("invalid date");const local=new Date(date.getTime()-5*3600000);return local.toISOString().slice(0,7);}

export function validateGrant(g){if(!g||!["free","purchase","monthly","institution"].includes(g.kind)||!Number.isSafeInteger(g.quantity)||g.quantity<1||!Number.isSafeInteger(g.completed)||!Number.isSafeInteger(g.reserved)||g.completed<0||g.reserved<0||g.completed+g.reserved>g.quantity||g.kind==="free"&&g.quantity!==2)throw Error("invalid credit grant");return g.quantity-g.completed-g.reserved;}
