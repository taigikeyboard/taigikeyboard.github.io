# One page per community layout and language, <language path>layout/<issue number>/, from
# _data/community_layouts.json (make layouts-data). Body: _includes/layout-detail.html.
class LayoutPages < Jekyll::Generator
  safe true

  def generate(site)
    (site.data['community_layouts'] || []).each do |entry|
      site.data['languages'].each do |language|
        subpath = "layout/#{Integer(entry['number'])}/"
        page = Jekyll::PageWithoutAFile.new(site, site.source, "#{language['path']}#{subpath}".delete_prefix('/'), 'index.html')
        page.content = '{% include layout-detail.html %}'
        page.data.merge!(
          'layout' => 'page',
          'language' => language['id'],
          'lang' => language['tag'],
          'title' => entry['title'],
          'description' => entry['description'].join(' '),
          'subpath' => subpath,
          'entry' => entry
        )
        page.data['locale'] = language['locale'] if language['locale']
        site.pages << page
      end
    end
  end
end
