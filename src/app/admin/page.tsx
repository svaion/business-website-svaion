import type { Metadata } from "next";
import { admin } from "@/application/admin/admin";
import { Admin } from "@/ui/admin/Admin";
import { IconSprite } from "@/ui/brand/IconSprite";
import "@/ui/styles/projects.css";
import "@/ui/styles/admin.css";

export const metadata: Metadata = { title: admin.title, robots: { index: false, follow: false } };

export default function AdminPage() {
  return (
    <>
      <IconSprite />
      <Admin />
    </>
  );
}
