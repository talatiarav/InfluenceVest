// notifications.ts
// Typed email notifications for each contract lifecycle event.
// Every attempt is recorded in notification_log, so a failed email is visible instead of silent.
// Dev mode logs to the console; set SMTP_HOST (and friends) to send real mail.

import nodemailer from "nodemailer";
import { pool } from "./db";
import { getConfig, explorerAddressUrl } from "./config";
import {
  NotifyContractDeployedParams, NotifyContractFundedParams,
  NotifyDealActivatedParams, NotifyDealExpiredParams,
  NotifyRepaymentCompleteParams, NotifyDealOverdueParams, DealRecord,
} from "./types";

interface MailTransport {
  sendMail: (options: { from: string; to: string; subject: string; text: string }) => Promise<unknown>;
}

let transporter: MailTransport | null = null;

function getTransport(): MailTransport {
  if (transporter) return transporter;

  if (process.env.SMTP_HOST) {
    transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST,
      port: parseInt(process.env.SMTP_PORT ?? "587", 10),
      secure: process.env.SMTP_SECURE === "true",
      auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
    });
  } else {
    transporter = {
      sendMail: async ({ to, subject, text }) => {
        console.log(`\n[EMAIL dev mode] To: ${to}\n  Subject: ${subject}\n  ${text.slice(0, 160).replace(/\n/g, " ")}...`);
      },
    };
  }
  return transporter;
}

const FROM = (): string => process.env.FROM_EMAIL ?? "noreply@influencevest.local";
const dealLink = (deal: DealRecord): string => `${getConfig().frontendUrl}/?deal=${encodeURIComponent(deal.id)}`;
const contractLine = (deal: DealRecord): string => {
  const url = explorerAddressUrl(deal.contractAddress);
  return url ? `Contract:   ${deal.contractAddress}\nExplorer:   ${url}` : `Contract:   ${deal.contractAddress}`;
};

async function send(deal: DealRecord, kind: string, to: string, subject: string, text: string): Promise<void> {
  let status: "sent" | "failed" = "sent";
  let error: string | null = null;
  try {
    await getTransport().sendMail({ from: FROM(), to, subject, text });
  } catch (err) {
    status = "failed";
    error = err instanceof Error ? err.message : "unknown error";
    console.error(`Notification ${kind} to ${to} failed: ${error}`);
  }
  await pool.query(
    "INSERT INTO notification_log (deal_id, kind, recipient, status, error) VALUES ($1,$2,$3,$4,$5)",
    [deal.id, kind, to, status, error]
  ).catch((e: unknown) => console.error("Could not write notification_log:", e instanceof Error ? e.message : e));
}

export async function notifyContractDeployed({
  investorEmail, influencerUsername, deal,
}: NotifyContractDeployedParams): Promise<void> {
  await send(deal, "deployed", investorEmail,
    `Your investment contract with @${influencerUsername} is ready to fund`,
    `Your contract has been deployed.

Investment:  $${deal.principalUSDC} USDC
Return:      $${deal.returnAmountUSDC} USDC
Lock period: ${deal.lockDays} days
${contractLine(deal)}

Fund it here: ${dealLink(deal)}

The influencer has ${deal.acceptanceDays} days to accept after you fund.
If they don't, you can reclaim your funds from the same page.`);
}

export async function notifyContractFunded({
  influencerEmail, investorName, deal,
}: NotifyContractFundedParams): Promise<void> {
  await send(deal, "funded", influencerEmail,
    `${investorName} funded your deal: action required`,
    `${investorName} deposited $${deal.principalUSDC} USDC into your contract.

You owe back:         $${deal.returnAmountUSDC} USDC within ${deal.lockDays} days of accepting
Acceptance deadline:  ${deal.acceptanceDeadline}

Accept here: ${dealLink(deal)}

Accepting releases the $${deal.principalUSDC} USDC to your wallet.
If you don't accept by the deadline, the investor can reclaim the funds.`);
}

export async function notifyDealActivated({
  investorEmail, influencerUsername, deal,
}: NotifyDealActivatedParams): Promise<void> {
  await send(deal, "activated", investorEmail,
    `@${influencerUsername} accepted your deal`,
    `@${influencerUsername} accepted and received your $${deal.principalUSDC} USDC.

Repayment amount: $${deal.returnAmountUSDC} USDC
Track this deal:  ${dealLink(deal)}`);
}

export async function notifyDealExpired({
  investorEmail, influencerUsername, deal,
}: NotifyDealExpiredParams): Promise<void> {
  await send(deal, "refunded", investorEmail,
    `Deal with @${influencerUsername} closed: funds returned`,
    `@${influencerUsername} didn't accept within ${deal.acceptanceDays} days, and your $${deal.principalUSDC} USDC was reclaimed to your wallet.

Browse other creators: ${getConfig().frontendUrl}/`);
}

export async function notifyRepaymentComplete({
  investorEmail, influencerUsername, deal,
}: NotifyRepaymentCompleteParams): Promise<void> {
  await send(deal, "complete", investorEmail,
    `@${influencerUsername} fully repaid: withdraw your funds`,
    `@${influencerUsername} completed repayment of $${deal.returnAmountUSDC} USDC.

Withdraw here: ${dealLink(deal)}`);
}

export async function notifyDealOverdue({
  investorEmail, influencerEmail, influencerUsername, deal,
}: NotifyDealOverdueParams): Promise<void> {
  await Promise.all([
    send(deal, "overdue", investorEmail,
      `Deal with @${influencerUsername} is overdue`,
      `@${influencerUsername} has not repaid $${deal.returnAmountUSDC} USDC.
Due date was: ${deal.repaymentDeadline}
${contractLine(deal)}`),
    send(deal, "overdue", influencerEmail,
      `Your repayment to ${deal.investorName} is overdue`,
      `You owe $${deal.returnAmountUSDC} USDC to ${deal.investorName}.
Deadline: ${deal.repaymentDeadline}
Repay here: ${dealLink(deal)}`),
  ]);
}
