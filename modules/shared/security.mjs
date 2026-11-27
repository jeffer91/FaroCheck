// Pure policy checks for use AFTER a trusted server verifies identity and loads permissions.
// Never build context from client input, localStorage or user_metadata. SQL remains authoritative.
const staffActions = Object.freeze({
 control_admin: Object.freeze(['control.read','control.configure']),
 business_admin: Object.freeze(['business.read','business.manage']),
 security_admin: Object.freeze(['security.audit','security.manage_roles'])
});
export function permitsStaff(context,action){
 if(!context||context.verified!==true||context.aal!=='aal2'||!Array.isArray(context.roles))return false;
 return context.roles.some(role=>Object.hasOwn(staffActions,role)&&staffActions[role].includes(action));
}
export function permitsOwnReport(context,asset){
 return Boolean(context&&asset&&context.verified===true&&typeof context.userId==='string'&&context.userId.length&&
 Array.isArray(context.accountIds)&&typeof asset.accountId==='string'&&context.accountIds.includes(asset.accountId)&&
 asset.ownerId===context.userId&&asset.bucket==='fc-review-reports'&&asset.lifecycle==='available'&&asset.reviewStatus==='completed'&&
 (asset.expiresAt===null||(typeof asset.expiresAt==='number'&&Number.isFinite(asset.expiresAt)&&asset.expiresAt>Date.now())));
}
