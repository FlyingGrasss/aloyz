import type { MetadataRoute } from "next";

/** iPhone only allows push alerts for a site added to the home screen, which needs this. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Aloyz",
    short_name: "Aloyz",
    description: "WhatsApp ve Instagram otomasyon paneli",
    id: "/dashboard",
    start_url: "/dashboard",
    scope: "/",
    display: "standalone",
    background_color: "#ffffff",
    theme_color: "#ffffff",
    lang: "tr",
    icons: [{ src: "/Aloyz.png", sizes: "1024x1024", type: "image/png" }],
  };
}
