import type { Metadata } from "next";
import { AdminView } from "@/components/Admin";

// The owner's page. It isn't in the dock and search engines are asked to leave it out; anyone may open it, but
// only the contract's owner can change anything (the contract itself refuses everyone else).
export const metadata: Metadata = {
  title: "Owner's page · Lucky Token",
  robots: { index: false, follow: false },
};

export default function AdminPage() {
  return <AdminView />;
}
