p = 'app/server/api.js'
s = open(p, encoding='utf-8').read()
old = """          user, license: lic, version: VERSION,"""
new = """          user, perms: permsOf(db, user), license: lic, version: VERSION,"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)

p = 'app/renderer/js/app.js'
s = open(p, encoding='utf-8').read()

# each nav entry names the permission it needs, so a role only sees what it can open
old = """function sidebarItems() {
  return [
    { href: '#/tables', icon: ICON.tables, label: 'الطاولات', badge: S.boot && S.boot.openOrders },
    { href: '#/orders', icon: ICON.orders, label: 'الطلبات المفتوحة' },
    { href: '#/pos', icon: ICON.cashier, label: 'كاشير سريع' },
    { href: '#/menu', icon: ICON.menu, label: 'المنيو والأصناف' },
    { href: '#/kitchen', icon: ICON.kitchen, label: 'المطبخ' },
    { href: '#/buy', icon: ICON.buy, label: 'المخزون والمواد' },
    { href: '#/profit', icon: ICON.reports, label: 'الأرباح' },
    { href: '#/reports', icon: ICON.reports, label: 'التقارير' },
    { href: '#/purchases', icon: ICON.buy, label: 'المشتريات' },
    { href: '#/customers', icon: ICON.staff, label: 'العملاء والولاء' },
    { href: '#/reservations', icon: ICON.clock, label: 'الحجوزات' },
    { href: '#/delivery', icon: ICON.cart, label: 'التوصيل' },
    { href: '#/staff', icon: ICON.staff, label: 'الموظفين والورديات' },
    { href: '#/roles', icon: ICON.lock, label: 'الصلاحيات' },
    { href: '#/settings', icon: ICON.settings, label: 'الإعدادات' },
    { href: '#/printers', icon: ICON.printer, label: 'الطابعات' },
    { href: '#/license', icon: ICON.license, label: 'الترخيص' },
  ];
}"""
new = """function sidebarItems() {
  const items = [
    { href: '#/tables', icon: ICON.tables, label: 'الطاولات', badge: S.boot && S.boot.openOrders, perm: 'tables' },
    { href: '#/orders', icon: ICON.orders, label: 'الطلبات المفتوحة', perm: 'orders' },
    { href: '#/pos', icon: ICON.cashier, label: 'كاشير سريع', perm: 'pos' },
    { href: '#/menu', icon: ICON.menu, label: 'المنيو والأصناف', perm: 'menu' },
    { href: '#/kitchen', icon: ICON.kitchen, label: 'المطبخ', perm: 'kitchen' },
    { href: '#/buy', icon: ICON.buy, label: 'المخزون والمواد', perm: 'stock' },
    { href: '#/profit', icon: ICON.reports, label: 'الأرباح', perm: 'profit' },
    { href: '#/reports', icon: ICON.reports, label: 'التقارير', perm: 'reports' },
    { href: '#/purchases', icon: ICON.buy, label: 'المشتريات', perm: 'purchases' },
    { href: '#/customers', icon: ICON.staff, label: 'العملاء والولاء', perm: 'customers' },
    { href: '#/reservations', icon: ICON.clock, label: 'الحجوزات', perm: 'reservations' },
    { href: '#/delivery', icon: ICON.cart, label: 'التوصيل', perm: 'delivery' },
    { href: '#/staff', icon: ICON.staff, label: 'الموظفين والورديات', perm: 'staff' },
    { href: '#/roles', icon: ICON.lock, label: 'الصلاحيات', perm: 'staff' },
    { href: '#/settings', icon: ICON.settings, label: 'الإعدادات', perm: 'settings' },
    { href: '#/printers', icon: ICON.printer, label: 'الطابعات', perm: 'settings' },
    { href: '#/license', icon: ICON.license, label: 'الترخيص', perm: 'license' },
  ];
  // the sidebar only offers what the role can actually open; the API refuses the rest anyway
  const perms = (S.boot && S.boot.perms) || [];
  return items.filter((i) => !i.perm || perms.includes(i.perm));
}"""
assert old in s
s = s.replace(old, new, 1)

# a refused screen must say so instead of leaving a blank page
old = """  } catch (e) {
    if (e.status === 401) { S.token = null; sessionStorage.removeItem('srcf_token'); return screenLogin(); }
    toast(e.message, true);
  }"""
new = """  } catch (e) {
    if (e.status === 401) { S.token = null; sessionStorage.removeItem('srcf_token'); return screenLogin(); }
    if (e.status === 403) {
      mountShell(`<div class="page"><div class="panel"><h3>مالكش صلاحية</h3><div style="padding:18px">
        <div class="note bad">${esc(e.message)}</div>
        <p style="margin:12px 0;color:#3A4051">الشاشة دي مش متاحة لدورك. صاحب المحل يفتحهالك من شاشة الصلاحيات.</p>
        <button class="btn green" data-act="home">رجوع للطاولات</button></div></div></div>`, null);
      const back = document.querySelector('[data-act="home"]');
      if (back) back.onclick = () => go('#/tables');
      toast(e.message, true);
      return;
    }
    toast(e.message, true);
  }"""
assert old in s
s = s.replace(old, new, 1)
open(p, 'w', encoding='utf-8').write(s)
print('nav filtered by role, refusal screen added')
