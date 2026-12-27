export function propertyStaffIds(property = {}) {
  return [...new Set([property.assignedTo, property.assignedSupervisor, property.createdBy]
    .filter(Boolean).map(id => String(id._id || id)))];
}

export function uniqueEmailRecipients(staff, fallbackEmail = "") {
  const recipients = new Map();
  // Prefer an admin link when two staff accounts share the same mailbox.
  const sorted = [...staff].sort((a, b) => Number(b.role === "admin") - Number(a.role === "admin"));
  for (const person of sorted) {
    if (person.status !== "active") continue;
    const email = String(person.email || "").trim().toLowerCase();
    if (email && !recipients.has(email)) recipients.set(email, { ...person, email });
  }
  const email = String(fallbackEmail || "").trim().toLowerCase();
  if (email && !recipients.has(email)) recipients.set(email, { name: "Akshar Estate Team", email, role: "admin" });
  return [...recipients.values()];
}
