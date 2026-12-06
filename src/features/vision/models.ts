import { Asset } from 'expo-asset';
import { useEffect, useState } from 'react';

// Modeller uygulamaya gömülü (assets/models/<platform>). İnternetten indirme yok: bazı ağlar huggingface.co'yu
// engelliyor, sahada da internet olmayabilir. Kaynak ve sha256: Hugging Face software-mansion (docs/09 adım 18).
// NOT: YOLO26 ağırlıkları AGPL — yalnızca prototip; yayından önce Apache/MIT modele geçilecek.
import { BUNDLED } from './model-table';

export type ModelKey = keyof typeof BUNDLED;
export const MODEL_KEYS = Object.keys(BUNDLED) as ModelKey[];

type Config = (typeof BUNDLED)[ModelKey]['base'];

/** Gömülü modelin yerel dosya yolunu çözer; hazır olana kadar `config` null. */
export function useBundledModel(key: ModelKey): { config: Config | null; error?: string } {
  const [state, setState] = useState<{ key: ModelKey; config: Config | null; error?: string }>({ key, config: null });

  useEffect(() => {
    let alive = true;
    const { asset, base } = BUNDLED[key];
    Asset.fromModule(asset)
      .downloadAsync() // geliştirmede Metro'dan önbelleğe kopyalar; derlemede zaten pakette
      .then((a) => {
        const uri = a.localUri ?? a.uri;
        // ExecuTorch düz dosya yolu ister: "file://" öneki akışı bozar
        const path = decodeURIComponent(uri.replace(/^file:\/\//, ''));
        if (alive) setState({ key, config: { ...base, modelPath: path } as Config });
      })
      .catch((e: unknown) => alive && setState({ key, config: null, error: String(e) }));
    return () => {
      alive = false;
    };
  }, [key]);

  return state.key === key ? state : { config: null };
}
