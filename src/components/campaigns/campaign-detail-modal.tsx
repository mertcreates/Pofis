"use client";

import { useEffect, useRef, useState } from "react";
import { Check, Copy, ExternalLink, FileText, Phone, Star } from "lucide-react";
import Modal from "@/components/modal.js";
import { cityLabel, formatCampaignEndDate, formatFileSize } from "@/lib/campaigns/formatting";
import type { CampaignItem } from "@/lib/campaigns/types";
import { extractSafeHttpsUrl, isSafeCampaignPortalUrl } from "@/lib/campaigns/urls";
import { ui } from "@/lib/ui-text.js";

export function CampaignDetailModal({
  campaign,
  isFavorite,
  onToggleFavorite,
  onClose,
}: {
  campaign: CampaignItem;
  isFavorite?: boolean;
  onToggleFavorite?: () => void;
  onClose: () => void;
}) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const copyTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    };
  }, []);

  async function handleCopy(key: string, value: string, message: string) {
    if (copyTimer.current !== null) window.clearTimeout(copyTimer.current);
    if (!navigator.clipboard?.writeText) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setAnnouncement(message);
      copyTimer.current = window.setTimeout(() => {
        setCopiedKey(null);
      }, 1800);
    } catch {
      setCopiedKey(null);
    }
  }

  const endDateLabel = formatCampaignEndDate(campaign.endDate);
  const metaDescription = `${campaign.category} · ${cityLabel(campaign.city)} · ${ui.campaigns.endDateMeta(endDateLabel)}`;
  const safeWebsite = campaign.website ? extractSafeHttpsUrl(campaign.website) : null;
  const safePortalUrl = isSafeCampaignPortalUrl(campaign.portalUrl) ? campaign.portalUrl : null;

  return (
    <Modal
      title={campaign.brand}
      description={metaDescription}
      className="campaign-detail-modal"
      initialFocus="title"
      onClose={onClose}
    >
      <p className="visually-hidden" role="status">{announcement}</p>

      {campaign.rateInFile || campaign.offers.length === 0 ? (
        <div className="campaign-offer-box campaign-offer-box--muted">
          <div className="campaign-offer-row">
            <span className="campaign-offer-rate">{ui.campaigns.specialRate}</span>
            <span className="campaign-offer-desc">{ui.campaigns.rateInFileNotice}</span>
          </div>
          {safePortalUrl && (
            <div>
              <a
                className="campaign-portal-link"
                href={safePortalUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{ui.campaigns.openPortal}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
            </div>
          )}
        </div>
      ) : (
        <div className="campaign-offer-box">
          <div className="campaign-offer-rows">
            {campaign.offers.map((offer, index) => (
              <div className="campaign-offer-row" key={`${offer.rate ?? "text"}-${index}`}>
                <span className="campaign-offer-rate">{offer.rate ?? ui.campaigns.specialRate}</span>
                <span className="campaign-offer-desc">{offer.text}</span>
              </div>
            ))}
          </div>
          {campaign.codes.length > 0 && (
            <div className="campaign-codes-list">
              {campaign.codes.map((entry) => {
                const key = `code:${entry.code}`;
                const copied = copiedKey === key;
                return (
                  <div className="campaign-code-row" key={entry.code}>
                    <div className="campaign-code-left">
                      <span className="campaign-code-value">{entry.code}</span>
                      {entry.note && <span className="campaign-code-note">{entry.note}</span>}
                    </div>
                    <button
                      type="button"
                      className="campaign-copy-btn"
                      data-copied={copied || undefined}
                      onClick={() => void handleCopy(key, entry.code, `${entry.code} · ${ui.campaigns.copied}`)}
                    >
                      {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                      <span>{copied ? ui.campaigns.copied : ui.campaigns.copy}</span>
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      <dl className="campaign-facts">
        <div className="campaign-fact">
          <dt>{ui.campaigns.whoLabel}</dt>
          <dd>{campaign.eligibility}</dd>
        </div>
        <div className="campaign-fact">
          <dt>{ui.campaigns.howLabel}</dt>
          <dd>{campaign.requirement}</dd>
        </div>
        <div className="campaign-fact">
          <dt>{ui.campaigns.channelLabel}</dt>
          <dd>{campaign.channel}</dd>
        </div>
      </dl>

      {campaign.details.length > 0 && (
        <section className="campaign-details-section" aria-label={ui.campaigns.detailsHeading}>
          <h3>{ui.campaigns.detailsHeading}</h3>
          <ul className="campaign-details-list">
            {campaign.details.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </section>
      )}

      {campaign.files.length > 0 && (
        <div className="campaign-files-list">
          {campaign.files.map((file) => {
            const sizeLabel = formatFileSize(file.sizeBytes);
            return (
              <div className="campaign-file-row" key={file.id}>
                <div className="campaign-file-info">
                  <FileText size={15} aria-hidden="true" />
                  <span className="campaign-file-name">{file.name}</span>
                  {sizeLabel && <span className="campaign-file-size">{sizeLabel}</span>}
                </div>
                {safePortalUrl && (
                  <a
                    className="campaign-portal-link"
                    href={safePortalUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <span>{ui.campaigns.openInPortal}</span>
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            );
          })}
        </div>
      )}

      {(campaign.phones.length > 0 || campaign.address) && (
        <section className="campaign-contact" aria-label={ui.campaigns.contactHeading}>
          {campaign.phones.length > 0 && (
            <div className="campaign-phones">
              {campaign.phones.map((phone, index) => {
                const key = `phone:${phone.value}:${index}`;
                const copied = copiedKey === key;
                const label = ui.campaigns.copyPhoneLabel(phone.label, phone.value);
                return (
                  <button
                    type="button"
                    className="campaign-phone-btn"
                    key={key}
                    data-copied={copied || undefined}
                    onClick={() => void handleCopy(key, phone.value, `${label} · ${ui.campaigns.phoneCopied}`)}
                  >
                    {copied ? <Check size={13} aria-hidden="true" /> : <Phone size={13} aria-hidden="true" />}
                    <span>{copied ? ui.campaigns.phoneCopied : label}</span>
                    {!copied && <Copy size={12} aria-hidden="true" />}
                  </button>
                );
              })}
            </div>
          )}
          {campaign.address && <p className="campaign-address">{campaign.address}</p>}
        </section>
      )}

      <div className="campaign-modal-actions">
        <div className="campaign-modal-links">
          {safeWebsite ? (
            <>
              <a
                className="button-link primary"
                href={safeWebsite}
                target="_blank"
                rel="noopener noreferrer"
              >
                <span>{ui.campaigns.openWebsite}</span>
                <ExternalLink size={14} aria-hidden="true" />
              </a>
              {safePortalUrl && (
                <a
                  className="campaign-portal-link"
                  href={safePortalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  <span>{ui.campaigns.portalShort}</span>
                  <ExternalLink size={14} aria-hidden="true" />
                </a>
              )}
            </>
          ) : safePortalUrl ? (
            <a
              className="button-link primary"
              href={safePortalUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <span>{ui.campaigns.openPortal}</span>
              <ExternalLink size={14} aria-hidden="true" />
            </a>
          ) : null}
        </div>
        {onToggleFavorite && (
          <button
            type="button"
            className={`campaign-modal-fav-btn${isFavorite ? " is-favorited" : ""}`}
            aria-pressed={!!isFavorite}
            onClick={onToggleFavorite}
          >
            <Star size={14} fill={isFavorite ? "currentColor" : "none"} aria-hidden="true" />
            <span>{isFavorite ? ui.campaigns.removeFavorite : ui.campaigns.addFavorite}</span>
          </button>
        )}
      </div>
    </Modal>
  );
}
