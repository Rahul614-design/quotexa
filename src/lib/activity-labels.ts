/** Human sentences for audit log entries. */
const LABELS: Record<string, Record<string, string>> = {
  customer: { created: "Customer created", updated: "Customer details updated", archived: "Customer archived", restored: "Customer restored" },
  product: { created: "Product created", updated: "Product updated", archived: "Product archived", restored: "Product restored", bulk_created: "Products added" },
  quotation: {
    created: "Quotation created", updated: "Quotation updated", duplicated: "Quotation duplicated", submitted: "Submitted for approval",
    approved: "Quotation approved", rejected_internal: "Approval rejected", sent: "Quotation sent", viewed: "Viewed by customer",
    accepted: "Accepted by customer", rejected: "Rejected by customer", cancelled: "Quotation cancelled", expired: "Quotation expired",
    comment: "Customer commented", change_request: "Customer requested changes", deleted: "Draft deleted", link_created: "New customer link created", link_revoked: "Customer link turned off", approval_step: "Approval level passed",
    payment_recorded: "Payment recorded", payment_voided: "Payment voided", payment_link_created: "Payment link created", payment_link_cancelled: "Payment link cancelled", payment_received_online: "Online payment received",
  },
  payment: { recorded: "Payment recorded", voided: "Payment voided", link_created: "Payment link created", captured: "Online payment received" },
  follow_up: { created: "Follow-up scheduled", completed: "Follow-up completed", updated: "Follow-up updated", cancelled: "Follow-up cancelled" },
  approval_rule: { created: "Approval rule added", updated: "Approval rule changed", deleted: "Approval rule deleted" },
  pricing_rule: { created: "Pricing rule added", updated: "Pricing rule changed", deleted: "Pricing rule deleted" },
  member: { joined: "Joined the team", role_changed: "Role changed", disabled: "Access removed", enabled: "Access restored" },
  invitation: { invited: "Invitation sent", revoked: "Invitation revoked" },
  organization: { created: "Organization created", logo_updated: "Logo updated", onboarding_completed: "Setup completed", settings_updated: "Settings updated" },
};

export function activityLabel(entityType: string, action: string): string {
  return LABELS[entityType]?.[action] ?? `${entityType.replace("_", " ")} ${action.replace("_", " ")}`;
}
