'use client';

import { Button } from '@web-app/ui/components/button';
import { Dialog, DialogContent, DialogTitle } from '@web-app/ui/components/dialog';
import { Icon, type IconName } from '@web-app/ui/components/icon';
import { Input } from '@web-app/ui/components/input';
import { AppearanceSettings } from '@web-app/ui/components/appearance-settings';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { useTables } from '../hooks/use-rows';
import { SignOutButton } from './sign-out-button';

const system = [
  { href: '/admin/model', label: 'Data model', icon: 'model' },
  { href: '/admin/endpoints', label: 'Endpoints', icon: 'endpoint' },
  { href: '/admin/users', label: 'Users', icon: 'user' },
  { href: '/admin/roles', label: 'Roles', icon: 'role' },
  { href: '/admin/jobs', label: 'Jobs', icon: 'job' },
] as const;

/** From this many tables on, a field finds them by name. */
const MANY = 9;

function Entry({
  href,
  label,
  icon,
  onOpen,
}: {
  readonly href: string;
  readonly label: string;
  readonly icon: IconName;
  readonly onOpen: () => void;
}) {
  const path = usePathname();
  // Making a table is an entry of its own, though its address is under the data model.
  const current = path === href || (path.startsWith(`${href}/`) && path !== '/admin/model/new');
  return (
    <li>
      <Link
        href={href}
        aria-current={current ? 'page' : undefined}
        onClick={onOpen}
        className="flex items-center gap-2 rounded-lg border-l-2 border-transparent px-2.5 py-1.5 hover:bg-sidebar-accent focus-visible:ring-3 focus-visible:ring-ring/50 focus-visible:outline-none aria-[current]:border-primary aria-[current]:bg-sidebar-accent aria-[current]:font-medium"
      >
        <Icon name={icon} />
        <span className="truncate">{label}</span>
      </Link>
    </li>
  );
}

function Navigation({ onOpen }: { readonly onOpen: () => void }) {
  const { data = [] } = useTables();
  const [wanted, setWanted] = useState('');
  const tables = data
    .map(({ name, label }) => ({ name, label: label ?? name }))
    .filter((table) =>
      `${table.label} ${table.name}`.toLowerCase().includes(wanted.trim().toLowerCase()),
    )
    .sort((a, b) => a.label.localeCompare(b.label));
  return (
    <nav aria-label="Main" className="grid content-start gap-4 overflow-y-auto">
      <ul>
        <Entry href="/admin/model/new" label="Create table" icon="plus" onOpen={onOpen} />
      </ul>
      <div className="grid gap-1">
        <p className="px-2.5 text-xs font-medium text-muted-foreground">Content</p>
        {data.length >= MANY && (
          <Input
            type="search"
            aria-label="Find in the list"
            placeholder="Find"
            value={wanted}
            onChange={(event) => {
              setWanted(event.target.value);
            }}
          />
        )}
        <ul className="grid gap-0.5">
          {tables.map(({ name, label }) => (
            <Entry
              key={name}
              href={`/admin/content/${encodeURIComponent(name)}`}
              label={label}
              icon="table"
              onOpen={onOpen}
            />
          ))}
        </ul>
        {data.length === 0 && <p className="px-2.5 py-1.5 text-muted-foreground">No table yet</p>}
      </div>
      <div className="grid gap-1">
        <p className="px-2.5 text-xs font-medium text-muted-foreground">System</p>
        <ul className="grid gap-0.5">
          {system.map((entry) => (
            <Entry key={entry.href} {...entry} onOpen={onOpen} />
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** Beside the page on a wide screen; on a narrow one behind the menu button. */
export function Sidebar({ email }: { readonly email: string }) {
  const [menu, setMenu] = useState(false);
  const [look, setLook] = useState(false);
  const close = () => {
    setMenu(false);
  };
  const parts = (
    <>
      <Link href="/admin" className="px-2.5 font-semibold" onClick={close}>
        Admin
      </Link>
      <Navigation onOpen={close} />
      <div className="mt-auto grid gap-1 border-t pt-3">
        <p className="truncate px-2.5 text-muted-foreground">{email}</p>
        <Button
          variant="ghost"
          className="justify-start"
          onClick={() => {
            close();
            setLook(true);
          }}
        >
          <Icon name="look" />
          Appearance
        </Button>
        <SignOutButton />
      </div>
    </>
  );
  return (
    <>
      <header className="sticky top-0 z-40 flex items-center gap-2 border-b bg-sidebar p-2 md:hidden">
        <Button
          variant="ghost"
          onClick={() => {
            setMenu(true);
          }}
        >
          <Icon name="menu" />
          Menu
        </Button>
      </header>
      <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col gap-4 border-r bg-sidebar p-3 text-sm text-sidebar-foreground md:flex">
        {parts}
      </aside>
      <Dialog open={menu} onOpenChange={setMenu}>
        <DialogContent className="top-0 left-0 flex h-dvh max-h-none w-72 max-w-[85vw] translate-x-0 translate-y-0 flex-col rounded-none bg-sidebar">
          <div className="flex items-center justify-between">
            <DialogTitle>Menu</DialogTitle>
            <Button variant="ghost" size="icon" aria-label="Close" onClick={close}>
              <Icon name="close" />
            </Button>
          </div>
          {parts}
        </DialogContent>
      </Dialog>
      <Dialog open={look} onOpenChange={setLook}>
        <DialogContent>
          <DialogTitle>Appearance</DialogTitle>
          <AppearanceSettings />
          <Button
            onClick={() => {
              setLook(false);
            }}
          >
            Done
          </Button>
        </DialogContent>
      </Dialog>
    </>
  );
}
