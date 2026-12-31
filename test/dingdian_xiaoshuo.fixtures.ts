// Excerpts captured from https://www.dingdian-xiaoshuo.com on 2026-12-31.
// Only the markup needed by the parsers is kept.

export function dingdianSearchJsonp(content: string): string {
  return `search(${JSON.stringify({ id: 0, content })});`;
}

export const dingdianHomeHtml = `
<div class="nav">
  <a href="/category/1.html" itemprop="url"><span itemprop="name">玄幻</span></a>
  <a href="/category/2.html" itemprop="url"><span itemprop="name">都市</span></a>
</div>
<div class="row">
<div class="box">
<h2 class="title"><span>玄幻</span></h2>
<div class="pic_txt_list" itemscope="itemscope" itemtype="http://schema.org/Book">
<div class="pic"><img src="https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg" alt="第一庶女" itemprop="image" /></div>
<h3><a href="/n/diyishunv/" itemprop="url"><span itemprop="name">第一庶女</span></a></h3>
<p class="info">作者: <span itemprop="author">爱心果冻</span></p>
<p class="description" itemprop="description">南宫世家庶出七小姐、昊云第一美人。却是个懦弱无能、胸无点墨的...</p>
</div>
<ul class="list" itemscope="itemscope" itemtype="http://schema.org/ItemList">
<li itemprop="itemListElement"><a href="/n/houmenjiao/" itemprop="url"><span itemprop="name">侯门娇</span></a><span class="author">一个女人</span></li><li itemprop="itemListElement"><a href="/n/shenyiwangfeihaotaoqi/" itemprop="url"><span itemprop="name">神医王妃好淘气</span></a><span class="author">谜语</span></li><li itemprop="itemListElement"><a href="/n/quannenbaobiao/" itemprop="url"><span itemprop="name">全能保镖</span></a><span class="author">歪歪王</span></li><li itemprop="itemListElement"><a href="/n/xiedidenulifei/" itemprop="url"><span itemprop="name">邪帝的奴隶妃</span></a><span class="author">明日香</span></li><li itemprop="itemListElement"><a href="/n/xinghedadi/" itemprop="url"><span itemprop="name">星河大帝</span></a><span class="author">梦入神机</span></li>
</ul>
</div>
</div><div class="row">
<div class="box">
<h2 class="title"><span>都市</span></h2>
<div class="pic_txt_list" itemscope="itemscope" itemtype="http://schema.org/Book">
<div class="pic"><img src="https://img.c0m.io/quanben5.com/upload/book_images/1/78.jpg" alt="极品太子爷" itemprop="image" /></div>
<h3><a href="/n/jipintaiziye/" itemprop="url"><span itemprop="name">极品太子爷</span></a></h3>
<p class="info">作者: <span itemprop="author">浮沉</span></p>
<p class="description" itemprop="description">唐生回到17岁的时候，拾缺补憾，那一世因自已跳楼的少女，这一世...</p>
</div>
<ul class="list" itemscope="itemscope" itemtype="http://schema.org/ItemList">
<li itemprop="itemListElement"><a href="/n/quancai/" itemprop="url"><span itemprop="name">权财</span></a><span class="author">尝谕</span></li><li itemprop="itemListElement"><a href="/n/guanchangxinxiu/" itemprop="url"><span itemprop="name">官场新秀</span></a><span class="author">二月二十八日</span></li><li itemprop="itemListElement"><a href="/n/jipintianwang/" itemprop="url"><span itemprop="name">极品天王</span></a><span class="author">我本疯狂</span></li><li itemprop="itemListElement"><a href="/n/chaojisouguiyi/" itemprop="url"><span itemprop="name">超级搜鬼仪</span></a><span class="author">我丑到灵魂深处</span></li><li itemprop="itemListElement"><a href="/n/hunshixiaonongmin/" itemprop="url"><span itemprop="name">混世小农民</span></a><span class="author">领导人</span></li>
</ul>
</div>
</div>
`;

export const dingdianCategoryHtml = `
<div class="breadcrumb" itemprop="breadcrumb"><a href="/">顶点小说网</a>&rsaquo;
<a href="/category/1.html">玄幻</a>&rsaquo;
第1页
</div>
<div class="box" itemscope="itemscope" itemtype="http://schema.org/Book">
	<img src="https://img.c0m.io/quanben5.com/upload/book_images/7/6947.jpg" class="pic" alt="绝世神通" itemprop="image" />
	<h2 class="title" itemprop="name"><a itemprop="url" href="/n/jueshishentong/">绝世神通</a></h2>
	<p>作者：<span itemprop="author">独孤小杜</span></p>
	<p class="description"><span itemprop="description">星空万千，强者无数，天才如林，妖孽横生。一个逆境崛起的坚毅少年，一步步历经生死不断蜕变。</span></p>
</div><div class="box" itemscope="itemscope" itemtype="http://schema.org/Book">
	<img src="https://img.c0m.io/quanben5.com/upload/book_images/8/7711.jpg" class="pic" alt="武噬蛮荒" itemprop="image" />
	<h2 class="title" itemprop="name"><a itemprop="url" href="/n/wushimanhuang/">武噬蛮荒</a></h2>
	<p>作者：<span itemprop="author">一颗</span></p>
	<p class="description"><span itemprop="description">武道之中，体现武道威力的技法被称作“武技”。武技品级有高低。</span></p>
</div>
<div class="pagination">
<ul>
<li class="totalpages">10/27483</li>
<li class="off">1</li><li class="off">&laquo;</li><li class="active">1</li><li><a href="/category/1_2.html">2</a></li><li><a href="/category/1_3.html">3</a></li><li><a href="/category/1_4.html">4</a></li><li><a href="/category/1_5.html">5</a></li><li class="off">&raquo;</li><li class="last"><a href="/category/1_2749.html">2749</a></li></ul></div>
`;

export const dingdianSearchCardsHtml = `
<div class="box" itemscope="itemscope" itemtype="http://schema.org/Book">
      <img src="https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg" class="pic" alt="<b>第一庶女</b>" itemprop="image" />
      <h2 class="title" itemprop="name"><a itemprop="url" href="/n/diyishunv/"><b>第一庶女</b></a></h2>
      <p>作者：<span itemprop="author">爱心果冻</span></p>
      <p class="description"><span itemprop="description">南宫世家庶出七小姐、昊云第一美人。却是个懦弱无能、胸无点墨、疯癫痴傻全占的苦命小姐。</span></p>
</div>
<div class="box" itemscope="itemscope" itemtype="http://schema.org/Book">
      <img src="https://img.c0m.io/quanben5.com/upload/book_images/15/14049.jpg" class="pic" alt="凤凰斗：<b>第一庶女</b>" itemprop="image" />
      <h2 class="title" itemprop="name"><a itemprop="url" href="/n/fenghuangdou-diyishunv/">凤凰斗：<b>第一庶女</b></a></h2>
      <p>作者：<span itemprop="author">南宫思</span></p>
      <p class="description"><span itemprop="description">慕容薇，慕容家三小姐。有绝色之容，闭月羞花之貌，却生性胆小怯懦，说话结巴。</span></p>
</div>
`;

export const dingdianSearchEmptyHtml = `<p class="tip">没有搜索到：<b>不存在的小说xyz</b></p>`;

export const dingdianDetailHtml = `
<div class="breadcrumb" itemprop="breadcrumb"><a href="/">顶点小说网</a>&rsaquo;
<a href="/category/1.html">玄幻</a>&rsaquo;
《第一庶女》
</div>

<div class="box" itemscope="itemscope" itemtype="http://schema.org/Book">
<img src="https://img.c0m.io/quanben5.com/upload/book_images/14/13071.jpg" class="pic" alt="第一庶女" itemprop="image" />
<h1 class="title" itemprop="name">第一庶女</h1>
<p>作者：<span itemprop="author">爱心果冻</span></p>
<p><a href="/n/diyishunv/xiaoshuo.html" class="button" itemprop="url">开始阅读</a></p>
<p class="description" itemprop="description">南宫世家庶出七小姐、昊云第一美人。却是个懦弱无能、胸无点墨、疯癫痴傻全占的苦命小姐。父不疼、亲不爱，南宫家族皆以她为耻。 还惨遭未婚夫抛弃，成为天下最大的笑柄。</p>
</div>
`;

export const dingdianCatalogHtml = `
<div class="box">
<h1 class="title1" itemprop="headline">第一庶女 章节列表</h1>
<p class="author">作者：<span itemprop="author">爱心果冻</span></p>
<h2 class="title2"><span>正文</span></h2>
<ul class="list" itemscope="itemscope" itemtype="http://schema.org/ItemList"><li itemprop="itemListElement"><a href="/n/diyishunv/20239.html" itemprop="url"><span itemprop="name">第一章</span></a></li><li itemprop="itemListElement"><a href="/n/diyishunv/20240.html" itemprop="url"><span itemprop="name">第二章</span></a></li><li itemprop="itemListElement"><a href="/n/diyishunv/20241.html" itemprop="url"><span itemprop="name">第三章</span></a></li></ul>
</div>
`;

export const dingdianChapterHtml = `
<div class="main" itemscope itemtype="http://schema.org/Article">
<h1 class="headline" itemprop="headline">第一章</h1>
<p class="tc">书名:<a href="/n/diyishunv/" itemprop="url">《<span itemprop="name">第一庶女</span>》</a> 作者:<span itemprop="author">爱心果冻</span></p>
<div itemprop="articleBody" class="articlebody" id="content">
<p>第一章()</p><p>古色古香的房间里，少女一袭大红华服，咬着嘴唇坐在镜前。看着镜子里插满珠花、浓妆艳抹的自己，她慢慢放下艳红的唇膏盒，猛地咧嘴大笑起来，活脱脱的一个傻小姐。</p><p>血红的牙齿暴露在空气中，那鲜红的唇膏涂到鼻子和下巴上，活像个吸血的僵尸，空气中还弥漫着一股难闻刺鼻的脂粉味。</p><!--PAGE 1--><p>傻小姐握紧玉佩，抹了下眼泪后，慢慢转身，模样好不凄惨。</p><p>就在众人都以为她又会像往常一样跑回家去告状时，没想到，傻小姐一头撞上边上的大石头。</p><!--PAGE 2-->
</div>
<div class="list_page"><span>上一页</span><span><a href="/n/diyishunv/xiaoshuo.html" rel="contents" itemprop="url">目录</a></span><span><a href="/n/diyishunv/20240.html" itemprop="url" rel="next">下一页</a></span></div><div class="c"></div>
</div>
`;
