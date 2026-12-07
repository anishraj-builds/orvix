import PDFDocument from 'pdfkit';
import type { ReadinessBreakdown } from './types.ts';

export function buildHandoverCertificatePdf(params: {
  organizationName: string;
  handoverCode: string;
  title: string;
  handoverType: string;
  status: string;
  ownerNickname: string;
  ownerCode: string;
  recipientNickname: string;
  recipientCode: string;
  reviewerNickname?: string;
  approverNickname?: string;
  approvedAt?: string | null;
  completedAt?: string | null;
  pinnedCapsules?: Array<{ title: string; version: number }>;
  responsibilityTitles?: string[];
  readiness: ReadinessBreakdown;
  generatedAt: string;
  provenance: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const isCompleted = params.status === 'Completed';
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      compress: false,
      info: {
        Title: isCompleted
          ? `ORVIX Digital Handover Completion Certificate (${params.handoverCode})`
          : `ORVIX Pre-Completion Status Report (${params.handoverCode})`,
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', (err: Error) => reject(err));

    // Header band
    doc.rect(0, 0, doc.page.width, 96).fill('#171717');
    doc.fillColor('#FFF21A').fontSize(22).font('Helvetica-Bold').text('ORVIX', 48, 24);
    doc
      .fillColor(isCompleted ? '#16A34A' : '#FFF21A')
      .fontSize(10)
      .font('Helvetica-Bold')
      .text(
        isCompleted
          ? 'DIGITAL HANDOVER COMPLETION CERTIFICATE (SIGNED OFF)'
          : 'HANDOVER STATUS REPORT (PRE-COMPLETION — NOT A COMPLETION CERTIFICATE)',
        48,
        54
      );
    doc
      .fillColor('#A66BFF')
      .fontSize(11)
      .font('Helvetica-Bold')
      .text(params.handoverCode, 400, 28, { align: 'right', width: 147 });

    if (!isCompleted) {
      doc
        .fillColor('#DC2626')
        .fontSize(9)
        .font('Helvetica-Bold')
        .text(`STATUS: ${params.status.toUpperCase()} — PENDING FINAL SIGN-OFF`, 48, 74);
    }

    doc.fillColor('#171717').fontSize(17).font('Helvetica-Bold').text(params.title, 48, 118);
    doc
      .fillColor('#525252')
      .fontSize(9.5)
      .font('Helvetica')
      .text(
        `Organization: ${params.organizationName}  |  Type: ${params.handoverType}  |  Status: ${params.status}  |  Provenance: ${params.provenance}`,
        48,
        146
      );

    doc.moveTo(48, 168).lineTo(547, 168).strokeColor('#E5E5E5').stroke();

    // Parties (strictly pseudonymous)
    doc.fillColor('#171717').fontSize(11.5).font('Helvetica-Bold').text('Transfer Parties & Sign-Off Chain (Pseudonymous Identifiers Only)', 48, 182);
    doc
      .fontSize(9.5)
      .font('Helvetica')
      .text(`Outgoing Custodian: ${params.ownerNickname} (${params.ownerCode})`, 48, 202)
      .text(`Designated Successor: ${params.recipientNickname} (${params.recipientCode})`, 48, 218)
      .text(`Independent Reviewer: ${params.reviewerNickname || 'Unassigned'}`, 48, 234)
      .text(
        `Approver / Completion Sign-Off: ${params.approverNickname || 'Pending'}${params.completedAt ? ` · Completed ${params.completedAt}` : params.approvedAt ? ` · Approved ${params.approvedAt}` : ''}`,
        48,
        250
      )
      .text(`Generated At (UTC): ${params.generatedAt}`, 48, 266);

    // Pinned Capsules & Scope
    doc.fillColor('#171717').fontSize(11).font('Helvetica-Bold').text('Signed-Off Scope & Pinned Capsule Versions', 48, 290);
    const scopeLines = [
      ...(params.responsibilityTitles || []).map((r) => `Responsibility: ${r}`),
      ...(params.pinnedCapsules || []).map((c) => `Capsule: ${c.title} (pinned v${c.version})`),
    ];
    let sy = 308;
    doc.fontSize(9).font('Helvetica').fillColor('#3F3F46');
    if (scopeLines.length === 0) {
      doc.text('No capsule versions pinned yet.', 48, sy);
      sy += 14;
    } else {
      for (const line of scopeLines.slice(0, 6)) {
        doc.text(`• ${line}`, 48, sy, { width: 499 });
        sy += 14;
      }
    }

    // Readiness Score Box
    const boxY = Math.max(365, sy + 10);
    doc.rect(48, boxY, 499, 145).fillAndStroke('#FAFAF7', '#E5E5E5');
    doc
      .fillColor('#171717')
      .fontSize(11.5)
      .font('Helvetica-Bold')
      .text(`Deterministic Readiness Score: ${params.readiness.score}/100 — ${params.readiness.band}`, 64, boxY + 14);

    const comp = params.readiness.components;
    const rows = [
      `Knowledge Completeness (20%): ${comp.knowledgeCompleteness.score}%`,
      `Evidence Verification (15%): ${comp.evidenceVerification.score}%`,
      `Dependency Coverage (15%): ${comp.dependencyCoverage.score}%`,
      `Resource & Permission Readiness (15%): ${comp.resourcePermissionReadiness.score}%`,
      `Successor Practical Capability (25%): ${comp.successorCapability.score}%`,
      `Risk Resolution (10%): ${comp.riskResolution.score}%`,
    ];
    let ry = boxY + 38;
    doc.fontSize(9.5).font('Helvetica').fillColor('#171717');
    for (const r of rows) {
      doc.text(r, 64, ry);
      ry += 16;
    }

    // Blockers
    const blockY = boxY + 160;
    doc.fillColor('#171717').fontSize(11.5).font('Helvetica-Bold').text('Approval Gate & Blockers', 48, blockY);
    if (params.readiness.blockers.length === 0) {
      doc
        .fillColor('#16A34A')
        .fontSize(9.5)
        .font('Helvetica')
        .text(
          isCompleted
            ? 'All gates verified and transfer signed off.'
            : 'No technical blockers detected; awaiting formal lifecycle sign-off.',
          48,
          blockY + 18
        );
    } else {
      let by = blockY + 18;
      doc.fillColor('#DC2626').fontSize(9.5).font('Helvetica');
      for (const b of params.readiness.blockers.slice(0, 5)) {
        doc.text(`- ${b}`, 48, by, { width: 499 });
        by += 15;
      }
    }

    // Footer disclaimer
    doc
      .fillColor('#737373')
      .fontSize(8)
      .font('Helvetica')
      .text(
        isCompleted
          ? 'This Completion Certificate omits legal names, personal emails, and secret credentials per ORVIX pseudonymous identity policy. Possession of this document or Handover ID alone does not grant system access.'
          : 'Pre-Completion Status Report only. Completion Certificate is issued strictly after final workflow sign-off.',
        48,
        742,
        { width: 499 }
      );

    doc.end();
  });
}
