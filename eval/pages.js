// Six small pages modelled on common admin-app screens. Each target has a
// recorded selector of the kind real suites use (#id, data-testid, class).
module.exports = [
  {
    name: 'settings-form',
    html: `<main><h1>Account</h1><h2>Profile settings</h2>
<form aria-label="Profile" class="form">
  <div class="row"><label for="fn">First name</label><input id="fn" name="first_name" class="input"></div>
  <div class="row"><label for="ln">Last name</label><input id="ln" name="last_name" class="input"></div>
  <div class="row"><label for="em">Email</label><input id="em" name="email" type="email" class="input"></div>
  <div class="actions"><button id="save" class="btn btn-primary" data-testid="save-profile">Save</button>
  <button id="cancel" class="btn btn-secondary" data-testid="cancel-profile">Cancel</button>
  <button id="reset" class="btn btn-link" type="reset">Reset</button></div>
</form></main>`,
    targets: ['#save', '[data-testid="cancel-profile"]', '#fn', '#ln', '#em', '#reset'],
  },
  {
    name: 'users-table',
    html: `<main><h1>Users</h1><table class="tbl"><thead><tr><th>Name</th><th>Role</th><th></th></tr></thead><tbody>
<tr><td>Alice Chen</td><td>Admin</td><td><button class="btn-sm edit" data-testid="edit-alice">Edit</button><button class="btn-sm del" data-testid="del-alice">Delete</button></td></tr>
<tr><td>Bob Diaz</td><td>Viewer</td><td><button class="btn-sm edit" data-testid="edit-bob">Edit</button><button class="btn-sm del" data-testid="del-bob">Delete</button></td></tr>
<tr><td>Chandra Rao</td><td>Editor</td><td><button class="btn-sm edit" data-testid="edit-chandra">Edit</button><button class="btn-sm del" data-testid="del-chandra">Delete</button></td></tr>
</tbody></table><button id="add-user" class="btn btn-primary">Add user</button></main>`,
    targets: ['[data-testid="edit-bob"]', '[data-testid="del-alice"]', '[data-testid="edit-chandra"]', '#add-user'],
  },
  {
    name: 'toolbar-icons',
    html: `<main><h1>Documents</h1><div role="toolbar" class="toolbar">
<button class="icon-btn b-edit" title="Edit"><i class="fa-pencil"></i></button>
<button class="icon-btn b-copy" title="Duplicate"><i class="fa-copy"></i></button>
<button class="icon-btn b-share"><svg><title>share</title></svg></button>
<button class="icon-btn b-trash"><svg><title>trash</title></svg></button>
</div><p class="hint">Select a document to enable actions.</p></main>`,
    targets: ['.b-edit', '.b-copy', '.b-share', '.b-trash'],
  },
  {
    name: 'sidebar-nav',
    html: `<nav aria-label="Main" class="side"><ul>
<li><a id="nav-home" class="nav-link" href="/home">Home</a></li>
<li><a id="nav-billing" class="nav-link" href="/billing">Billing</a></li>
<li><a id="nav-settings" class="nav-link" href="/settings">Settings</a></li>
<li><a id="nav-help" class="nav-link" href="/help">Help</a></li></ul></nav>
<main><h1>Home</h1><a class="cta" href="/settings">Open settings</a></main>`,
    targets: ['#nav-billing', '#nav-settings', '#nav-help', '.cta'],
  },
  {
    name: 'confirm-dialog',
    html: `<main><h1>Project Alpha</h1><button id="open-del" class="btn danger">Delete project</button></main>
<div role="dialog" aria-labelledby="dlg-t" class="modal"><h2 id="dlg-t">Delete project?</h2>
<p>This cannot be undone.</p>
<button id="dlg-confirm" class="btn danger" data-testid="confirm">Delete</button>
<button id="dlg-cancel" class="btn" data-testid="dismiss">Keep project</button></div>`,
    targets: ['#dlg-confirm', '#dlg-cancel', '#open-del'],
  },
  {
    name: 'login',
    html: `<main><h1>Sign in</h1><form aria-label="Sign in" class="auth">
<label for="u">Username</label><input id="u" name="username" class="field">
<label for="p">Password</label><input id="p" name="password" type="password" class="field">
<label><input id="rem" type="checkbox" name="remember"> Remember me</label>
<button id="login" class="btn btn-primary" type="submit">Sign in</button>
<a id="forgot" href="/reset" class="link">Forgot password?</a></form></main>`,
    targets: ['#u', '#p', '#rem', '#login', '#forgot'],
  },
];
