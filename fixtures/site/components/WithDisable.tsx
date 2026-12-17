import { useEffect } from "react";

export function WithDisable({ src }: { src: string }) {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => {}, []);
  return <img src={src} />;
}
