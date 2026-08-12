import { conditions } from "@/app/data/conditions";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ConditionPageClient from "./ConditionPageClient";
import JsonLd from "@/components/JsonLd";
import { breadcrumbJsonLd } from "@/lib/schema";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const condition = conditions.find(c => c.slug === decodedSlug);

  if (!condition) {
    return {
      title: "Nie znaleziono strony",
      description: "Strona o danym schorzeniu nie została znaleziona.",
    };
  }

  const title = `${condition.title} ${condition.subtitle} – konsultacja online`;
  const description = condition.metaDescription || `Dowiedz się wszystkiego o ${condition.subtitle}. szybki dostęp do profesjonalnych konsultacji.`;
  // Sciezki wzgledne (np. "/obraz.png") Next.js rozwinie wzgledem metadataBase
  // z root layout (https://lekarzeiterapeuci.pl). Koniec placeholdera platforma.pl.
  const image = condition.heroImage;

  return {
    title,
    description,
    keywords: condition.keywords,
    alternates: {
      canonical: `/conditions/${condition.slug}`,
    },
    openGraph: {
      title,
      description,
      type: "article",
      url: `/conditions/${condition.slug}`,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: `${condition.title} ${condition.subtitle}`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image],
    },
    robots: {
      index: true,
      follow: true,
      googleBot: {
        index: true,
        follow: true,
        'max-video-preview': -1,
        'max-image-preview': 'large',
        'max-snippet': -1,
      },
    },
  };
}

export async function generateStaticParams() {
  return conditions.map((condition) => ({
    slug: condition.slug,
  }));
}

export default async function ConditionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const condition = conditions.find(c => c.slug === decodedSlug);

  if (!condition) {
    notFound();
  }

  return (
    <>
      <JsonLd data={breadcrumbJsonLd([
        { name: "Strona główna", url: "/" },
        { name: `${condition.title} ${condition.subtitle}`, url: `/conditions/${condition.slug}` },
      ])} />
      <ConditionPageClient condition={condition} />
    </>
  );
}