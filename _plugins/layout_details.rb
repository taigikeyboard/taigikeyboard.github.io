# frozen_string_literal: true

# One page per community layout (site.data.community_layouts, built by `make layouts-data`) in each
# language: /layout/<issue number>/ beside every page whose `subpath` is `layout/`, whose language
# front matter it takes. The body is _includes/layout-detail.html, which reads the record from `page.entry`.
class LayoutDetails < Jekyll::Generator
  STORE_SUBPATH = "layout/"
  LANGUAGE_KEYS = %w[layout language lang locale].freeze

  def generate(site)
    entries = site.data["community_layouts"] || []
    stores = site.pages.select { |page| page.data["subpath"] == STORE_SUBPATH }
    site.pages.concat(stores.product(entries).map { |store, entry| detail(site, store, entry) })
  end

  private

  def detail(site, store, entry)
    number = Integer(entry["number"])
    page = Jekyll::PageWithoutAFile.new(site, site.source, File.join(store.dir, number.to_s), "index.html")
    page.content = "{% include layout-detail.html %}"
    page.data.merge!(
      store.data.slice(*LANGUAGE_KEYS),
      "title" => entry["title"],
      "description" => entry["description"].join(" "),
      "subpath" => "#{STORE_SUBPATH}#{number}/",
      "entry" => entry
    )
    page
  end
end
