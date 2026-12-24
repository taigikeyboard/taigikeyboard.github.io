# frozen_string_literal: true

# The pages behind the layout store (site.data.community_layouts, built by `make layouts-data`), in each
# language, beside every page whose `subpath` is `layout/` and with that page's language front matter:
#   /layout/<issue number>/ — one layout: _includes/layout-detail.html, which reads `page.entry`.
#   /layout/by/<GitHub login>/ — one author's layouts: _includes/layout-author.html, which reads
#   `page.author_login` and `page.entries`.
class LayoutDetails < Jekyll::Generator
  STORE_SUBPATH = "layout/"
  LANGUAGE_KEYS = %w[layout language lang locale].freeze
  # A login becomes a folder name, so only GitHub's own characters pass.
  LOGIN = /\A[A-Za-z0-9-]+\z/

  def generate(site)
    entries = site.data["community_layouts"] || []
    stores = site.pages.select { |page| page.data["subpath"] == STORE_SUBPATH }
    stores.each do |store|
      entries.each { |entry| site.pages << detail(site, store, entry) }
      entries.group_by { |entry| entry["contributor"] }.each do |login, own|
        site.pages << author(site, store, login, own)
      end
    end
  end

  private

  def detail(site, store, entry)
    page(site, store, Integer(entry["number"]).to_s, "layout-detail.html",
         "title" => entry["title"], "description" => entry["description"].join(" "), "entry" => entry)
  end

  def author(site, store, login, entries)
    raise "Not a GitHub login: #{login.inspect}" unless LOGIN.match?(login)

    page(site, store, "by/#{login}", "layout-author.html",
         "title" => "@#{login}", "author_login" => login, "entries" => entries)
  end

  def page(site, store, path, body, data)
    page = Jekyll::PageWithoutAFile.new(site, site.source, File.join(store.dir, path), "index.html")
    page.content = "{% include #{body} %}"
    page.data.merge!(store.data.slice(*LANGUAGE_KEYS), "subpath" => "#{STORE_SUBPATH}#{path}/", **data)
    page
  end
end
