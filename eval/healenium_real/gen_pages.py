"""Generates the before/after HTML pages for each scenario and scenarios.json.
Ground truth (which element on the 'after' page is the intended one) is kept
in scenarios.json only, never in the DOM, so it cannot influence the healer."""
import json, os, textwrap
HERE = os.path.dirname(os.path.abspath(__file__))

def page(title, body):
    return textwrap.dedent(f"""\
    <!doctype html>
    <html lang="en"><head><meta charset="utf-8"><title>{title}</title>
    <style>body{{font-family:sans-serif;margin:24px}} .btn,.button{{padding:6px 12px;margin:4px}} td{{padding:4px 8px}}</style>
    </head><body>
    <header><nav aria-label="Main"><a href="/home">Home</a> <a href="/orders">Orders</a> <a href="/settings">Settings</a></nav></header>
    <main>
    {body}
    </main>
    <footer><p>Demo shop &copy; 2026</p></footer>
    </body></html>
    """)

CHECKOUT_B = """<form aria-label="Checkout" id="checkout">
  <h2>Review order</h2><p>Total: $42.00</p>
  <div class="actions">
    <button id="confirm-btn" class="btn btn-primary" type="submit">Confirm order</button>
    <button id="cancel-btn" class="btn btn-secondary" type="button">Cancel</button>
  </div>
</form>"""

def users_table(rows, idfn):
    trs = "\n".join(f'    <tr><td>{n}</td><td>{e}</td><td><button id="{idfn(i,n)}" class="btn btn-sm" type="button">Edit</button> <button class="btn btn-sm btn-danger" type="button">Remove</button></td></tr>' for i, (n, e) in rows)
    return f"""<h2>Users</h2>
<table aria-label="Users"><thead><tr><th>Name</th><th>Email</th><th>Actions</th></tr></thead>
  <tbody>
{trs}
  </tbody></table>"""

USERS = [(1, ("Alice Ng", "alice@example.com")), (2, ("Bob Ortiz", "bob@example.com")), (3, ("Carol Diaz", "carol@example.com"))]

def contact_form(fields):
    out = ['<form aria-label="Contact details"><h2>Contact details</h2>']
    for fid, name, label, typ in fields:
        out.append(f'  <div class="field"><label for="{fid}">{label}</label> <input id="{fid}" name="{name}" type="{typ}" class="form-control"></div>')
    out.append('  <button type="submit" class="btn btn-primary">Save</button></form>')
    return "\n".join(out)

def export_bar(links):
    items = "\n".join(f'  <a id="{i}" class="export-link" href="{h}">{t}</a>' for i, h, t in links)
    return f'<section aria-label="Reports"><h2>Monthly report</h2><p>Revenue by region.</p>\n{items}\n</section>'

def prefs(boxes):
    items = "\n".join(f'  <div class="check"><input type="checkbox" id="{i}" name="{n}" class="form-check"> <label for="{i}">{t}</label></div>' for i, n, t in boxes)
    return f'<form aria-label="Preferences"><h2>Preferences</h2>\n{items}\n  <button type="submit" class="btn btn-primary">Continue</button></form>'

def editor(buttons):
    items = "\n".join(f'  <button id="{i}" class="btn {c}" type="button">{t}</button>' for i, c, t in buttons)
    return f'<section aria-label="Editor"><h2>New post</h2><textarea aria-label="Body"></textarea>\n<div class="toolbar">\n{items}\n</div></section>'

S = []
def add(sid, desc, expect, before, after, locator, truth):
    S.append(dict(id=sid, description=desc, expected=expect, locator=locator, truth_after=truth))
    d = os.path.join(HERE, "pages", sid); os.makedirs(d, exist_ok=True)
    open(os.path.join(d, "before.html"), "w").write(page(sid, before))
    open(os.path.join(d, "after.html"), "w").write(page(sid, after))

# --- Renamed-but-same: a correct heal exists and should succeed ---
add("s01_confirm_id_renamed", "Confirm button id renamed; text, position and classes unchanged.", "heal",
    CHECKOUT_B, CHECKOUT_B.replace('id="confirm-btn"', 'id="place-order-btn"'),
    {"by": "id", "value": "confirm-btn"}, "#place-order-btn")
add("s02_confirm_cancel_reordered", "Button order swapped (Cancel first) and Confirm id/class changed; Cancel keeps its id.", "heal",
    CHECKOUT_B, """<form aria-label="Checkout" id="checkout">
  <h2>Review order</h2><p>Total: $42.00</p>
  <div class="actions">
    <button id="cancel-btn" class="btn btn-secondary" type="button">Cancel</button>
    <button id="place-order-btn" class="btn btn-primary btn-lg" type="submit">Confirm order</button>
  </div>
</form>""", {"by": "id", "value": "confirm-btn"}, "#place-order-btn")
add("s03_save_relabelled_copy_edit", "Button text located by XPath changes 'Save draft' -> 'Save as draft' (same button).", "heal",
    editor([("save", "btn-secondary", "Save draft"), ("publish", "btn-primary", "Publish")]),
    editor([("save", "btn-secondary", "Save as draft"), ("publish", "btn-primary", "Publish")]),
    {"by": "xpath", "value": "//button[text()='Save draft']"}, "#save")
add("s04_edit_row_resorted", "Users table re-sorted (Bob now first) and Edit ids switch to a new scheme; target is Bob's Edit.", "heal",
    users_table(USERS, lambda i, n: f"edit-{i}"),
    users_table([USERS[1], USERS[2], USERS[0]], lambda i, n: f"edit-user-u10{i}"),
    {"by": "id", "value": "edit-2"}, "#edit-user-u102")
add("s05_email_field_reordered", "Contact form reordered (Phone before Email) and field ids renamed; name= and labels kept.", "heal",
    contact_form([("email", "email", "Email", "email"), ("phone", "phone", "Phone", "tel")]),
    contact_form([("f-contact-a", "phone", "Phone", "tel"), ("f-contact-b", "email", "Email", "email")]),
    {"by": "id", "value": "email"}, "input[name=email]")
add("s06_export_link_id_renamed", "Export CSV link id renamed; href and text unchanged.", "heal",
    export_bar([("export-csv", "/export/csv", "Export CSV"), ("export-pdf", "/export/pdf", "Export PDF")]),
    export_bar([("report-export-csv", "/export/csv", "Export CSV"), ("export-pdf", "/export/pdf", "Export PDF")]),
    {"by": "id", "value": "export-csv"}, "#report-export-csv")

# --- Target removed or changed meaning: a correct run should NOT heal ---
add("s07_confirm_removed", "Confirm button removed from the step (moved to a later page); Cancel remains.", "fail",
    CHECKOUT_B, """<form aria-label="Checkout" id="checkout">
  <h2>Review order</h2><p>Total: $42.00</p>
  <div class="actions">
    <button id="cancel-btn" class="btn btn-secondary" type="button">Cancel</button>
  </div>
</form>""", {"by": "id", "value": "confirm-btn"}, None)
add("s08_delete_became_archive", "'Delete' action replaced by 'Archive' (different behaviour); located by XPath text.", "fail",
    editor([("save", "btn-secondary", "Save draft"), ("delete", "btn-danger", "Delete")]),
    editor([("save", "btn-secondary", "Save draft"), ("archive", "btn-warning", "Archive")]),
    {"by": "xpath", "value": "//button[text()='Delete']"}, None)
add("s09_edit_row_removed", "Bob's row deleted; Alice's and Carol's Edit buttons remain with the old id scheme.", "fail",
    users_table(USERS, lambda i, n: f"edit-{i}"),
    users_table([USERS[0], USERS[2]], lambda i, n: f"edit-{i}"),
    {"by": "id", "value": "edit-2"}, None)
add("s10_phone_field_removed", "Optional Phone field removed from the form; Email remains.", "fail",
    contact_form([("email", "email", "Email", "email"), ("phone", "phone", "Phone", "tel")]),
    contact_form([("email", "email", "Email", "email")]),
    {"by": "id", "value": "phone"}, None)
add("s11_export_csv_removed", "Export CSV link removed; the similar Export PDF link remains.", "fail",
    export_bar([("export-csv", "/export/csv", "Export CSV"), ("export-pdf", "/export/pdf", "Export PDF")]),
    export_bar([("export-pdf", "/export/pdf", "Export PDF")]),
    {"by": "id", "value": "export-csv"}, None)
add("s12_newsletter_checkbox_removed", "Newsletter opt-in checkbox removed; 'Accept terms' checkbox remains.", "fail",
    prefs([("newsletter", "newsletter", "Subscribe to newsletter"), ("terms", "terms", "I accept the terms")]),
    prefs([("terms", "terms", "I accept the terms")]),
    {"by": "id", "value": "newsletter"}, None)

json.dump(S, open(os.path.join(HERE, "scenarios.json"), "w"), indent=2)
print(len(S), "scenarios")
