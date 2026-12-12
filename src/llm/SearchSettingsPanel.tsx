import { useState } from "react";
import { useI18n } from "../i18n/context";
import { searchIds, searchProviders, type SearchProvider } from "./externalSearch";
import type { ChatSettings } from "./settings";

interface Props {
  settings: ChatSettings;
  onChange: (settings: ChatSettings) => void;
}

function SearchKey({ settings, onChange, id }: Props & { id: SearchProvider }) {
  const { t } = useI18n();
  const [draft, setDraft] = useState("");
  const field = `${id}ApiKey` as const;
  const path = JSON.stringify([field]);
  const saved = settings[field] || settings.encryptedCredentials?.[path];
  function save(value: string) {
    onChange({
      ...settings, [field]: value,
      ...(!value && {
        encryptedCredentials: { ...settings.encryptedCredentials, [path]: "" },
        externalSearch: settings.externalSearch === id ? "" : settings.externalSearch,
      }),
    });
    setDraft("");
  }
  return <div className="search-key-row">
    <label className="settings-field">
      <span>{searchProviders[id]} API key</span>
      <input type="password" autoComplete="off" value={draft}
        placeholder={settings[field] ? t("search.saved") : saved ? t("search.locked") : ""}
        onChange={event => setDraft(event.target.value)} />
    </label>
    <button type="button" disabled={!draft.trim()} onClick={() => save(draft.trim())}>{t("search.save")}</button>
    {saved && <button type="button" onClick={() => save("")}>{t("search.remove")}</button>}
  </div>;
}

export function SearchSettingsPanel(props: Props) {
  const { t } = useI18n();
  return <section className="jev-settings-card">
    <header><div><strong>{t("search.title")}</strong><small>{t("search.notice")}</small></div></header>
    {searchIds.map(id => <SearchKey key={id} id={id} {...props} />)}
  </section>;
}
