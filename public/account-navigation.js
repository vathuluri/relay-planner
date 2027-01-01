// Presentation only: existing account/security handlers remain responsible for actions.
export function wireAccountNavigation(root=document){
 const account=root.getElementById('account-bar'),settings=root.getElementById('workspace-settings');
 root.getElementById('account-open').onclick=()=>account.showModal();
 root.getElementById('settings-open').onclick=()=>settings.showModal();
 root.getElementById('account-close').onclick=()=>account.close();
 root.getElementById('settings-close').onclick=()=>settings.close();
 // Close the account menu before an existing device/phone dialog takes focus.
 for(const id of ['device-approval-open','phone-access-open'])root.getElementById(id).addEventListener('click',()=>account.close());
}
