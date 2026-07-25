import { knowledgeCards } from "@/app/data/knowledgeCards";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import ArticlePageClient from "./ArticlePageClient";
import JsonLd from "@/components/JsonLd";
import { articleJsonLd, breadcrumbJsonLd } from "@/lib/schema";

export interface ArticlePageData {
  tag: string;
  tagColor: string;
  title: string;
  subtitle?: string;
  description: string;
  image: string;
  slug: string;
  author?: string;
  publishedDate?: string;
  readTime?: string;
  sections?: {
    title: string;
    content: string[];
  }[];
  relatedArticles?: string[];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const article = knowledgeCards.find((a) => a.slug === decodedSlug);

  if (!article) {
    return {
      title: "Nie znaleziono artykułu",
      description: "Artykuł nie został znaleziony w bazie wiedzy.",
    };
  }

  const title = article.title;
  const description = article.description;
  // Sciezka wzgledna — Next.js rozwinie ja wzgledem metadataBase (root layout).
  const image = article.image;

  return {
    title,
    description,
    keywords: [
      "konsultacja online",
      "telekonsultacja",
      "porada medyczna",
      "zdrowie",
      article.tag.toLowerCase(),
    ],
    alternates: {
      canonical: `/baza-wiedzy/${article.slug}`,
    },
    openGraph: {
      title,
      description,
      type: "article",
      url: `/baza-wiedzy/${article.slug}`,
      publishedTime: article.publishedDate,
      authors: article.author ? [article.author] : undefined,
      images: [
        {
          url: image,
          width: 1200,
          height: 630,
          alt: article.title,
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
        "max-video-preview": -1,
        "max-image-preview": "large",
        "max-snippet": -1,
      },
    },
  };
}

export async function generateStaticParams() {
  return knowledgeCards.map((article) => ({
    slug: article.slug,
  }));
}

export default async function ArticlePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decodedSlug = decodeURIComponent(slug);
  const article = knowledgeCards.find((a) => a.slug === decodedSlug);

  if (!article) {
    notFound();
  }

  const relatedArticles = article.relatedArticles
    ? knowledgeCards.filter((a) => article.relatedArticles?.includes(a.slug))
    : [];

  return (
    <>
      <JsonLd data={articleJsonLd(article)} />
      <JsonLd data={breadcrumbJsonLd([
        { name: "Strona główna", url: "/" },
        { name: "Baza wiedzy", url: "/baza-wiedzy" },
        { name: article.title, url: `/baza-wiedzy/${article.slug}` },
      ])} />
      <ArticlePageClient
        article={article}
        relatedArticles={relatedArticles}
      />
    </>
  );
}
