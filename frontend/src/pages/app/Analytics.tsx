import { useState } from 'react';
import { PageHeader, Select } from '../../components/ui';
import { AnalyticsPanel } from '../../components/AnalyticsPanel';
import { useApi } from '../../lib/useApi';
import { useAuth } from '../../store/auth';
import type { Campaign, Domain, Link, Paged } from '../../lib/types';

export default function Analytics() {
  const limits = useAuth((s) => s.limits);
  const [scope, setScope] = useState('all');
  const links = useApi<Paged<Link>>('/links?pageSize=100&sort=clicks');
  const campaigns = useApi<{ items: Campaign[] }>(limits?.campaigns ? '/campaigns' : null);
  const domains = useApi<{ items: Domain[] }>(limits?.customDomains ? '/domains' : null);
  const [kind, id] = scope.split(':');
  const scopeObj = kind === 'link' ? { linkId: id } : kind === 'campaign' ? { campaignId: id } : kind === 'domain' ? { domainId: id } : {};
  return (
    <>
      <PageHeader title="Analytics" description="Database-backed, privacy-conscious analytics across all your links."
        actions={
          <Select className="w-72" value={scope} onChange={(e) => setScope(e.target.value)} aria-label="Scope">
            <option value="all">All links</option>
            {!!campaigns.data?.items.length && <optgroup label="Campaigns">{campaigns.data.items.map((c) => <option key={c.id} value={`campaign:${c.id}`}>{c.name}</option>)}</optgroup>}
            {!!domains.data?.items.length && <optgroup label="Domains">{domains.data.items.map((d) => <option key={d.id} value={`domain:${d.id}`}>{d.hostname}</option>)}</optgroup>}
            {!!links.data?.items.length && <optgroup label="Links">{links.data.items.map((l) => <option key={l.id} value={`link:${l.id}`}>{l.title ? `${l.title} (/${l.code})` : `/${l.code}`}</option>)}</optgroup>}
          </Select>
        } />
      <AnalyticsPanel key={scope} scope={scopeObj} showTopLinks={kind !== 'link'} />
    </>
  );
}
