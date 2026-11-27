export function authMode(mode){
 const modes={
 signin:{title:"Iniciar sesión",submit:"Ingresar",name:false,email:true,password:true,confirm:false,social:true,toggle:"Crear cuenta"},
 signup:{title:"Crear cuenta",submit:"Registrarme",name:true,email:true,password:true,confirm:true,social:true,toggle:"Ya tengo cuenta"},
 forgot:{title:"Recuperar contraseña",submit:"Enviar enlace",name:false,email:true,password:false,confirm:false,social:false,toggle:"Volver al inicio de sesión"},
 reset:{title:"Nueva contraseña",submit:"Guardar contraseña",name:false,email:false,password:true,confirm:true,social:false,toggle:""},
 profile:{title:"Mi perfil",submit:"Guardar perfil",name:true,email:false,password:false,confirm:false,social:false,toggle:""}
 };
 if(!Object.hasOwn(modes,mode))throw new Error("invalid mode");return modes[mode];
}

export function validateAuthInput(mode,values){
 const rules=authMode(mode);
 if(rules.name&&(!values.name.trim()||values.name.trim().length>80))return "Escribe un nombre de usuario de hasta 80 caracteres.";
 if(rules.email&&(!values.email.trim()||values.email.trim().length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim())))return "Escribe un correo electrónico válido.";
 if(rules.password&&(!values.password||values.password.length>128))return "Escribe una contraseña válida.";
 if(rules.confirm&&values.password.length<12)return "La contraseña debe tener al menos 12 caracteres.";
 if(rules.confirm&&values.password!==values.confirm)return "Las contraseñas no coinciden.";
 return null;
}

export function callbackInfo(href){
 const u=new URL(href), hash=new URLSearchParams(u.hash.slice(1));
 return {code:u.searchParams.get("code"),recovery:u.searchParams.get("flow")==="recovery",error:Boolean(u.searchParams.get("error")||u.searchParams.get("error_code")||hash.get("error")||hash.get("error_code")),legacyToken:hash.has("access_token")||hash.has("refresh_token")};
}

export function redirectURL(href,recovery=false){
 const u=new URL("./",href);u.search="";u.hash="";if(recovery)u.searchParams.set("flow","recovery");return u.href;
}
