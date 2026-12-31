// Excerpts captured from https://www.royalroad.com on 2026-12-31.
// Only the markup needed by the parsers is kept.

export const royalroadSearchCardsHtml = `
<div class="fiction-list-item row">
    <figure class="col-sm-2">
        <a href="/fiction/21220/mother-of-learning">
            <img class="img-responsive" data-type="cover" width="100" height="150" onLoad="this.dataset.loaded = 1" onError="this.onerror=function(){this.onerror=null; this.src=&#x27;/dist/img/nocover-new-min.png&#x27;}; this.src=&#x27;https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.jpg?time=1637247458&#x27;;" alt="Mother of Learning" src="https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.webp?time=1637247458" />
        </a>
    </figure>
    <div class="col-sm-10">
        <h2 class="fiction-title">
            <a href="/fiction/21220/mother-of-learning" class="font-red-sunglo bold">Mother of Learning</a>
        </h2>
        <div class="margin-bottom-10">
                    <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">Original</span>
                    <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">
                        COMPLETED
                    </span>
            <span class="tags">
                <input type="checkbox" id="showTags-21220" data-fiction-id="21220" onchange="showDescription(21220)"/>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=loop">Time Loop</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=adventure">Adventure</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=fantasy">Fantasy</a>
                <label for="showTags-21220"></label>
            </span>
        </div>

        <div class="row stats">
            <div class="col-sm-6 uppercase bold font-blue-dark">
                <i class="fa fa-users" aria-hidden="true"></i>
                <span>35,001 Followers</span>
            </div>
            <div class="col-sm-6 uppercase bold font-blue-dark">
                <i class="fa fa-calendar" aria-hidden="true"></i>
                <span><time unixtime="1688665661" datetime="2023-07-06T17:47:41.0000000Z" format="MMM dd, yyyy" >Jul 06, 2023</time></span>
            </div>
            <div id="description-21220" class="margin-top-10 col-xs-12" style="display: none; word-wrap: break-word; overflow-wrap: break-word">
                <p>Zorian is a teenage mage of humble birth and slightly above-average skill, attending his third year of education at Cyoria's magical academy.</p>
            </div>
        </div>
    </div>
</div>
<div class="fiction-list-item row">
    <figure class="col-sm-2">
        <a href="/fiction/36735/the-perfect-run">
            <img class="img-responsive" data-type="cover" width="100" height="150" onLoad="this.dataset.loaded = 1" onError="this.onerror=function(){this.onerror=null; this.src=&#x27;/dist/img/nocover-new-min.png&#x27;}; this.src=&#x27;https://www.royalroadcdn.com/public/covers-full/36735-the-perfect-run.jpg?time=1604749383&#x27;;" alt="The Perfect Run" src="https://www.royalroadcdn.com/public/covers-full/36735-the-perfect-run.webp?time=1604749383" />
        </a>
    </figure>
    <div class="col-sm-10">
        <h2 class="fiction-title">
            <a href="/fiction/36735/the-perfect-run" class="font-red-sunglo bold">The Perfect Run</a>
        </h2>
        <div class="margin-bottom-10">
                    <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">Original</span>
                    <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">
                        COMPLETED
                    </span>
            <span class="tags">
                <input type="checkbox" id="showTags-36735" data-fiction-id="36735" onchange="showDescription(36735)"/>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=loop">Time Loop</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=anti-hero_lead">Anti-Hero Lead</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=comedy">Comedy</a>
                <label for="showTags-36735"></label>
            </span>
        </div>

        <div class="row stats">
            <div class="col-sm-6 uppercase bold font-blue-dark">
                <i class="fa fa-calendar" aria-hidden="true"></i>
                <span><time unixtime="1755938760" datetime="2025-08-23T08:46:00.0000000Z" format="MMM dd, yyyy" >Aug 23, 2025</time></span>
            </div>
            <div id="description-36735" class="margin-top-10 col-xs-12" style="display: none; word-wrap: break-word; overflow-wrap: break-word">
                <p>Meet Ryan Roman, the impossible survivor. With the ability to loop through time and correct his wrongs, he is determined to save the woman he loves.</p>
            </div>
        </div>
    </div>
</div>
`;

export const royalroadSearchPaginationHtml = `
<div class=text-center><ul class='pagination justify-content-center'><li class="page-active"><a data-page='1' href="/fictions/search?page=1&amp;title=shadow">1</a></li><li ><a data-page='2' href="/fictions/search?page=2&amp;title=shadow">2</a></li><li><a data-page='2' href="/fictions/search?page=2&amp;title=shadow">Next &rsaquo;</a></li><li><a data-page='289' href="/fictions/search?page=289&amp;title=shadow">Last &raquo;</a></li></ul></div>
`;

const royalroadDetailHeader = `
<div class="row fic-header">
    <div class="col-md-3 text-center cover-col">
        <div class="cover-art-container">
            <img class="thumbnail inline-block" data-type="cover" onLoad="this.dataset.loaded = 1" onError="this.onerror=function(){this.onerror=null; this.src=&#x27;/dist/img/nocover-new-min.png&#x27;}; this.src=&#x27;https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.jpg?time=1637247458&#x27;;" alt="Mother of Learning" src="https://www.royalroadcdn.com/public/covers-full/21220-mother-of-learning.webp?time=1637247458"></img>
        </div>
    </div>
    <div class="col-md-5 col-lg-6 text-center md-text-left fic-title">
        <div class="col">
            <h1 class="font-white">Mother of Learning</h1>
            <h4 class="font-white">
                <span class="small font-white">by </span>
                <span>
                    <a href="/profile/100374" class="font-white">nobody103</a>
                </span>
            </h4>
        </div>
    </div>
</div>
<div class="fiction-info">
<div class="portlet light row" style="min-height: 180px;">
    <div class="col-md-8">
        <div class="margin-bottom-10" style="min-height: 10px">
                    <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">Original</span>
            <span class="label label-default label-sm bg-blue-hoki" style="overflow: hidden; display: inline-block; padding: 3px 5px;">
                COMPLETED
            </span>
            <span class="tags">
                <input type="checkbox" id="showTags"/>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=loop">Time Loop</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=adventure">Adventure</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=fantasy">Fantasy</a>
                        <a class="label label-default label-sm bg-blue-dark fiction-tag" href="/fictions/search?tagsAdd=mystery">Mystery</a>
                <label for="showTags"></label>
            </span>
        </div>
        <div class="description">
            <input type="checkbox" value="" id="showMore"/>
            <div class="hidden-content">
                <p>Zorian is a teenage mage of humble birth and slightly above-average skill, attending his third year of education at Cyoria's magical academy.</p>
<p>As it happens, time is something he is about to get plenty of.</p>
            </div>
            <label for="showMore" class="bold uppercase">Read more</label>
        </div>
    </div>
</div>
</div>
`;

export const royalroadDetailHtml = `
${royalroadDetailHeader}
<script>
    window.chapters = [
      {"id":301778,"volumeId":null,"title":"1. Good Morning Brother","slug":"1-good-morning-brother","date":"2018-10-28T21:34:43Z","order":0,"visible":1,"subscriptionTiers":null,"doesNotRollOver":false,"isUnlocked":true,"hiddenCount":null,"url":"/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother"},
      {"id":301781,"volumeId":null,"title":"2. Life\u2019s Little Problems","slug":"2-lifes-little-problems","date":"2018-10-28T21:45:44Z","order":1,"visible":1,"subscriptionTiers":null,"doesNotRollOver":false,"isUnlocked":true,"hiddenCount":null,"url":"/fiction/21220/mother-of-learning/chapter/301781/2-lifes-little-problems"},
      {"id":301778,"volumeId":null,"title":"1. Good Morning Brother","slug":"1-good-morning-brother","date":"2018-10-28T21:34:43Z","order":0,"visible":1,"subscriptionTiers":null,"doesNotRollOver":false,"isUnlocked":true,"hiddenCount":null,"url":"/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother"}
    ];
    window.volumes = [];
</script>
`;

export const royalroadLockedDetailHtml = `
${royalroadDetailHeader}
<script>
    window.chapters = [
      {"id":301778,"volumeId":null,"title":"1. Good Morning Brother","slug":"1-good-morning-brother","date":"2018-10-28T21:34:43Z","order":0,"visible":1,"subscriptionTiers":null,"doesNotRollOver":false,"isUnlocked":true,"hiddenCount":null,"url":"/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother"},
      {"id":301781,"volumeId":null,"title":"2. Life\u2019s Little Problems","slug":"2-lifes-little-problems","date":"2018-10-28T21:45:44Z","order":1,"visible":1,"subscriptionTiers":[1],"doesNotRollOver":false,"isUnlocked":false,"hiddenCount":null,"url":"/fiction/21220/mother-of-learning/chapter/301781/2-lifes-little-problems"}
    ];
    window.volumes = [];
</script>
`;

export const royalroadTableFallbackDetailHtml = `
${royalroadDetailHeader}
<table class="table no-border" id="chapters" data-chapters="2">
    <thead>
    <tr>
        <th data-priority="1">Chapter Name</th>
        <th class="text-right min-tablet-p" data-priority="2">Release Date</th>
    </tr>
    </thead>
    <tbody>
        <tr style="cursor: pointer" data-url="/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother" data-volume-id="null" class="chapter-row">
            <td>
                <a href="/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother">
                    1. Good Morning Brother
                </a>
            </td>
            <td data-content="0" class="text-right">
                <a href="/fiction/21220/mother-of-learning/chapter/301778/1-good-morning-brother" data-content="0">
                    <time unixtime="1540762483" title="Sunday, October 28, 2018 9:34:43 PM" datetime="2018-10-28T21:34:43.0000000+00:00" format="agoshort">8 years </time> ago
                </a>
            </td>
        </tr>
        <tr style="cursor: pointer" data-url="/fiction/21220/mother-of-learning/chapter/301781/2-lifes-little-problems" data-volume-id="null" class="chapter-row">
            <td>
                <a href="/fiction/21220/mother-of-learning/chapter/301781/2-lifes-little-problems">
                    2. Life&#x2019;s Little Problems
                </a>
            </td>
            <td data-content="1" class="text-right">
                <a href="/fiction/21220/mother-of-learning/chapter/301781/2-lifes-little-problems" data-content="1">
                    <time unixtime="1540763144" datetime="2018-10-28T21:45:44.0000000+00:00" format="agoshort">8 years </time> ago
                </a>
            </td>
        </tr>
    </tbody>
</table>
`;

export const royalroadChapterHtml = `
<div class="margin-bottom-20 portlet light dKKumhSnWiFq75vPUVtmTanQ"><div class="bold uppercase">Advertisement</div><div class="square const"><div class='nitropay-ad-placeholder' data-tag-name='Chapter_Top_Desktop_1'><div id="Chapter_Top_Desktop_1"></div></div></div></div>
<div class="chapter-inner chapter-content">
    <p style="text-align: center" class="rsfnQkpRrmTJBZgtsnTr1MvLxbiclbgRUD3MGKiOBkF8"><strong>Chapter 001<br></strong><strong>Good Morning Brother</strong></p>
<p class="rs4zo3L60x7cog2G0WdsuAPtdMQg7aJxxLGyPx1e5s12">Zorian’s eyes abruptly shot open as a sharp pain erupted from his stomach. His whole body convulsed, buckling against the object that fell on him, and suddenly he was wide awake, not a trace of drowsiness in his mind.</p>
<p class="rstKvJ3jmVfPplYe7lZDcsJTK5ronRB0IhoBCwOrZSK6">“Good morning, brother!” an annoyingly cheerful voice sounded right on top of him. “Morning, morning, <em>MORNING</em>!!!”</p>
<script>window.shouldNotAppear = 1;</script><div class="ad">Advertisement</div>
</div>
<div class="margin-bottom-20 portlet light dKKumhSnWiFq75vPUVtmTanQ"><div class="bold uppercase">Advertisement</div><div class="square const"><div class='nitropay-ad-placeholder' data-tag-name='Content_Mid'><div id="Content_Mid"></div></div></div></div>
<div class="portlet solid author-note-portlet">
    <div class="portlet-title">
        <div class="caption">
            <i class="fa fa-sticky-note"></i>
            <span class="caption-subject bold uppercase">A note from nobody103</span>
        </div>
    </div>
    <div class="portlet-body author-note"><p><strong>Check out the official Mother of Learning Kindle release!</strong></p></div>
</div>
`;

export const royalroadAuthorFictionsHtml = `
<title>nobody103&#x27;s Fictions | Royal Road</title>
<div class="profile-content">
    <div class="row">
        <div class="col-xs-12 col-sm-6 col-md-4 col-lg-3 padding-bottom-10">
            <div class="mt-element-overlay">
                <div class="row">
                    <div class="col-md-12">
                        <div class="mt-overlay-3">
                            <img src="https://www.royalroadcdn.com/public/covers-large/71045-zenith-of-sorcery.webp?time=1781531106" id="cover-71045-zenith-of-sorcery" onError="this.onerror=function(){this.onerror=null; this.src='/dist/img/nocover-new-min.png'}; this.src='https://www.royalroadcdn.com/public/covers-large/71045-zenith-of-sorcery.jpg?time=1781531106';" class="cover" alt="Zenith of Sorcery" ></img>
                            <div class="mt-overlay">
                                <h2>
                                    Zenith of Sorcery<br />
                                    <small class="font-white">ONGOING</small><br />
                                    <small class="font-white">1k pages</small><br />
                                        <span class="star star-48 font-red-sunglo"></span>
                                </h2>
                                <div class="mt-info">
                                    <div class="fiction-description">
                                        <p>After years of exile, Marcus is coming back home. A powerful mage with few equals, Marcus lives in a world full of monsters and powerful adepts.</p>
                                    </div>
                                    <a class="btn btn-default btn-outline" href="/fiction/71045/zenith-of-sorcery">View Page</a>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
        <div class="col-xs-12 col-sm-6 col-md-4 col-lg-3 padding-bottom-10">
            <div class="mt-element-overlay">
                <div class="row">
                    <div class="col-md-12">
                        <div class="mt-overlay-3">
                            <img src="/dist/img/nocover-new-min.png" id="cover-49033-mother-of-learning-the-au-chapters" onError="this.onerror=function(){this.onerror=null; this.src='/dist/img/nocover-new-min.png';" class="cover" alt="Mother of Learning: The AU Chapters" ></img>
                            <div class="mt-overlay">
                                <h2>
                                    Mother of Learning: The AU Chapters<br />
                                    <small class="font-white">INACTIVE</small><br />
                                    <small class="font-white">78 pages</small><br />
                                        <span class="star star-48 font-red-sunglo"></span>
                                </h2>
                                <div class="mt-info">
                                    <div class="fiction-description">
                                        <p>This is a collection of what-if scenarios for my other story, <a href="https://www.royalroad.com/fiction/21220/mother-of-learning" rel="noopener ugc nofollow">Mother of Learning</a>.</p>
                                    </div>
                                    <a class="btn btn-default btn-outline" href="/fiction/49033/mother-of-learning-the-au-chapters">View Page</a>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    </div>
</div>
`;
