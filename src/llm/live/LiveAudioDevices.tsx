import { useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { useI18n } from "../../i18n/context";
import { openSpeechMicrophone } from "../speechMicrophone";
import { speechErrorMessage } from "../speechErrors";

interface Props {
  microphone: string;
  speaker: string;
  canSelectSpeaker: boolean;
  onMicrophone: (id: string) => void;
  onSpeaker: (id: string) => void;
  onTesting: (value: boolean) => void;
}

export function LiveAudioDevices({ microphone, speaker, canSelectSpeaker, onMicrophone, onSpeaker, onTesting }: Props) {
  const { t } = useI18n();
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [status, setStatus] = useState("");
  const [testing, setTesting] = useState(false);
  const refresh = useRef(() => {});
  useEffect(() => {
    const media = navigator.mediaDevices;
    if (!media?.enumerateDevices) return;
    let active = true;
    const list = () => void media.enumerateDevices().then(items => {
      if (active) setDevices(items.filter(item => item.deviceId && item.deviceId !== "default"));
    }).catch(() => {});
    refresh.current = list;
    list();
    media.addEventListener?.("devicechange", list);
    return () => {
      active = false;
      refresh.current = () => {};
      media.removeEventListener?.("devicechange", list);
    };
  }, []);

  async function testMic() {
    setTesting(true);
    setStatus("");
    onTesting(true);
    try {
      const stream = await openSpeechMicrophone(microphone);
      try {
        refresh.current();
        setStatus(t("speech.micChecked"));
      } finally {
        stream.getTracks().forEach(track => track.stop());
      }
    } catch (error) {
      setStatus(speechErrorMessage(error, t));
    } finally {
      setTesting(false);
      onTesting(false);
    }
  }
  const inputs = devices.filter(item => item.kind === "audioinput");
  const outputs = devices.filter(item => item.kind === "audiooutput");
  return <>
    <label className="settings-field">
      <span>{t("speech.mic")}</span>
      <select value={microphone} disabled={testing} onChange={event => { setStatus(""); onMicrophone(event.target.value); }}>
        <option value="">{t("live.defaultSpeaker")}</option>
        {microphone && !inputs.some(item => item.deviceId === microphone) &&
          <option value={microphone}>{t("speech.savedMicrophone")}</option>}
        {inputs.map((item, i) => <option key={item.deviceId} value={item.deviceId}>{item.label || `${t("speech.mic")} ${i+1}`}</option>)}
      </select>
    </label>
    {canSelectSpeaker && <label className="settings-field">
      <span>{t("live.speaker")}</span>
      <select value={speaker} onChange={event => onSpeaker(event.target.value)}>
        <option value="">{t("live.defaultSpeaker")}</option>
        {speaker && !outputs.some(item => item.deviceId === speaker) && <option value={speaker} disabled>{t("live.speaker")} · {t("search.saved")}</option>}
        {outputs.map((item, i) => <option key={item.deviceId} value={item.deviceId}>{item.label || `${t("live.speaker")} ${i+1}`}</option>)}
      </select>
    </label>}
    <div className="live-mic-test">
      <button className="speech-secondary-button" type="button" disabled={testing} onClick={testMic}>
        <Mic size={14} />{t(testing ? "speech.checkingMic" : "speech.testMic")}
      </button>
      <span role="status">{status}</span>
    </div>
  </>;
}
