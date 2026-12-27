import nodemailer from "nodemailer";
import { env } from "../config/env.js";
import { Staff } from "../models/Staff.js";
import { buildPropertyEnquiryEmail, buildEnquiryThankYouEmail } from "../templates/propertyEnquiryEmail.js";

import { propertyStaffIds, uniqueEmailRecipients } from "./enquiryRecipients.js";

let transporter;

function smtpConfigured() {
  return Boolean(env.smtp.host && env.smtp.port && env.smtp.user && env.smtp.appPassword);
}

function getTransporter() {
  transporter ||= nodemailer.createTransport({
    host: env.smtp.host,
    port: env.smtp.port,
    secure: env.smtp.secure,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 15_000,
    auth: {
      user: env.smtp.user,
      pass: env.smtp.appPassword,
    },
  });
  return transporter;
}

function safeFailureReason(error) {
  const code = error?.code || error?.command || error?.responseCode || "smtp_error";
  return String(code).slice(0, 80);
}

export async function resolveEnquiryStaff(property = {}) {
  return Staff.find({ status: "active", $or: [{ role: "admin" }, { _id: { $in: propertyStaffIds(property) } }] })
    .select("name email role status").lean();
}

export async function sendPropertyEnquiryEmail({ property = {}, enquiry, staff }, options = {}) {
  const smtp = options.smtp || env.smtp;
  const configured = options.configured ?? smtpConfigured();
  const sendMail = options.sendMail || (mail => getTransporter().sendMail(mail));
  const recipients = uniqueEmailRecipients(staff || await resolveEnquiryStaff(property), smtp.fallbackRecipient || smtp.user);
  const attemptedAt = new Date();
  const deliver = async (recipient, content, customer = false) => {
    const result = { recipientStaffId: recipient._id || null, recipientEmail: recipient.email, attemptedAt };
    if (!configured) return { ...result, status: "skipped", failureReason: "smtp_not_configured" };
    try {
      const info = await sendMail({
        from: { name: smtp.fromName, address: smtp.user },
        to: recipient.email,
        ...content,
        ...(customer ? {} : { replyTo: enquiry.email || undefined }),
      });
      if (info?.rejected?.length) return { ...result, status: "failed", failureReason: "recipient_rejected" };
      return { ...result, status: "sent", sentAt: new Date(), failureReason: "" };
    } catch (error) {
      return { ...result, status: "failed", failureReason: safeFailureReason(error) };
    }
  };
  const [deliveries, customerNotification] = await Promise.all([
    Promise.all(recipients.map(person => deliver(person, buildPropertyEnquiryEmail({ supervisor: person, property, enquiry, siteOrigin: env.siteOrigin })))),
    enquiry.email
      ? deliver({ email: enquiry.email }, buildEnquiryThankYouEmail({ property, enquiry, siteOrigin: env.siteOrigin }), true)
      : Promise.resolve({ status: "skipped", attemptedAt, failureReason: "customer_email_missing" }),
  ]);
  const status = deliveries.some(item => item.status === "failed") ? "failed"
    : deliveries.length && deliveries.every(item => item.status === "sent") ? "sent" : "skipped";
  return {
    status, attemptedAt, deliveries, customerNotification,
    sentAt: status === "sent" ? new Date() : null,
    failureReason: deliveries.find(item => item.failureReason)?.failureReason || (deliveries.length ? "" : "recipient_missing"),
  };
}
