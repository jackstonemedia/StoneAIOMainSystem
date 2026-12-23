// Privacy Policy — drafted for launch; counsel review still owed
// before it is treated as final (see the end-to-end build report).
import React from 'react';
import { LegalLayout } from './TermsOfService';

function H({ children }: { children: React.ReactNode }) {
  return <h2 className="text-lg font-bold pt-2">{children}</h2>;
}

function P({ children }: { children: React.ReactNode }) {
  return <p className="text-text-main/90">{children}</p>;
}

export default function PrivacyPolicy() {
  return (
    <LegalLayout title="Privacy Policy" updated="December 23, 2026">
      <P>
        This policy explains what Stone AIO collects, how it is used, and the
        choices you have. Stone AI Platform (“we”, “us”) operates the Service.
      </P>
      <H>1. Data we collect</H>
      <P>
        Account data: your name, email address, and workspace details. Workspace
        data: the contacts, deals, messages, campaigns, and automations you
        create or connect. Billing data: payment is processed by Stripe; we
        store only your Stripe customer and subscription identifiers, never
        your full card number. Usage data: pages visited, features used, and
        AI token usage for metering your plan. If you connect a Gmail
        mailbox, we access messages only as needed for the features you
        use, such as reading threads for drafts or sending on your behalf.
        We use essential cookies/local storage for sign-in and workspace
        selection; we do not use advertising trackers.
      </P>
      <H>2. How AI processing works</H>
      <P>
        When you use the AI agent, copilots, or AI campaign tools, the relevant
        workspace content (for example, a conversation thread or a campaign
        brief) is sent to our AI model provider — DeepInfra, running the
        Qwen model — to generate a response. Under DeepInfra’s terms for
        directly hosted models, prompts and outputs from ordinary
        inference are not retained and are not used to train models,
        subject to exceptions for non-content metadata and records
        required for legal, security, fraud, or abuse purposes, support
        you authorize, and optional features we elect to enable.
        DeepInfra states its hosted inference runs in US data centers.
        When the agent uses web search, the search query (which the
        agent is instructed to keep free of customers’ personal
        details) is sent to Exa, our web search provider, and the
        returned results are used to compose the answer with source
        links. The agent’s
        memory stores only short statements you or your corrections create,
        visible and deletable from Settings, and never shared across
        workspaces.
      </P>
      <H>3. How we use data</H>
      <P>
        To operate and improve the Service, to bill your subscription, to
        enforce plan limits and acceptable use, to provide support, and to
        communicate about the Service. We do not sell your personal data or
        your contacts’ data, and we do not use it for advertising.
      </P>
      <H>4. Third parties</H>
      <P>
        We share data only with the processors needed to run the Service:
        Stripe (payments), Clerk (authentication), our hosting and database
        providers, DeepInfra (AI generation only, as
        above), Exa (web search queries only, as above), Google
        (Gmail, only for a mailbox you connect), and Sentry
        (error reporting, if enabled). If you join our Discord community,
        Discord processes what you post there under its own policy.
        We may disclose data if required by law or to protect the Service and
        its users.
      </P>
      <H>5. Retention</H>
      <P>
        Workspace data is kept while your account is active and for a
        reasonable window after cancellation, then deleted. You may delete
        individual records, memories, and conversations from within the app at
        any time. Backups may retain copies for a limited period.
      </P>
      <H>6. Security</H>
      <P>
        We use encrypted connections, workspace-scoped access controls, and
        role-based permissions. No system is perfectly secure; please keep
        your credentials private and tell us promptly if you suspect
        unauthorized access.
      </P>
      <H>7. Your choices and rights</H>
      <P>
        You may access, correct, export, or delete your account and workspace
        data from the app, disconnect connected mailboxes and channels, and
        opt out of non-essential communications. Depending on your location,
        you may have additional rights under applicable privacy law; contact
        us through the Support link in the app profile menu, which opens our
        Discord community, to exercise them.
      </P>
      <H>8. Changes</H>
      <P>
        We may update this policy; material changes will be posted here with a
        new date. Continued use after a change means you accept the new policy.
      </P>
    </LegalLayout>
  );
}
