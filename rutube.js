(function () {
    'use strict';

    var PLUGIN_ID = 'rutube_auto_source';
    var COMPONENT_ID = 'rutube_auto_source_component';
    var VERSION = '0.1.6';
    var PROXY_URL = 'https://wordpressdev.karpovpartners-it.ru/rutube/rutube_proxy.php';
    var PINNED_PLAYLISTS = [{
        id: '931514',
        title: 'Ван-Пис: плейлист Rutube',
        aliases: ['ван пис', 'ван-пис', 'one piece']
    }];

    function log(step, data) {
        var entry = {
            time: new Date().toISOString(),
            version: VERSION,
            step: step,
            data: data || {}
        };

        window.rutubeAutoSourceDebug = window.rutubeAutoSourceDebug || [];
        window.rutubeAutoSourceDebug.push(entry);

        if (window.rutubeAutoSourceDebug.length > 100) {
            window.rutubeAutoSourceDebug.shift();
        }

        if (window.console && console.log) {
            console.log('[RutubeAutoSource]', step, data || {});
        }
    }

    function warn(step, data) {
        log('WARN: ' + step, data);

        if (window.console && console.warn) {
            console.warn('[RutubeAutoSource]', step, data || {});
        }
    }

    function movieTitle(movie) {
        return (movie && (movie.title || movie.name || movie.original_title || movie.original_name) || '').toString().trim();
    }

    function altTitle(movie) {
        return (movie && (movie.original_title || movie.original_name || movie.title || movie.name) || '').toString().trim();
    }

    function movieYear(movie) {
        var date = movie && (movie.release_date || movie.first_air_date || movie.last_air_date || '');
        var match = (date + '').match(/\d{4}/);
        return match ? match[0] : '';
    }

    function isSerial(movie) {
        return !!(movie && (
            movie.number_of_seasons ||
            movie.number_of_episodes ||
            movie.first_air_date && !movie.release_date ||
            movie.name && !movie.title
        ));
    }

    function cleanText(value) {
        return (value || '').toString().toLowerCase()
            .replace(/ё/g, 'е')
            .replace(/[^a-zа-я0-9]+/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();
    }

    function buildQuery(movie) {
        var title = movieTitle(movie);
        var original = altTitle(movie);
        var year = movieYear(movie);
        var query = title || original;

        if (!query) return '';
        if (!isSerial(movie) && year && query.indexOf(year) === -1) query += ' ' + year;

        return query;
    }

    function unique(values) {
        var used = {};
        var result = [];

        values.forEach(function (value) {
            value = (value || '').toString().trim();
            if (value && !used[value]) {
                used[value] = true;
                result.push(value);
            }
        });

        return result;
    }

    function noDash(value) {
        return (value || '').toString().replace(/[-‐‑‒–—]+/g, ' ').replace(/\s+/g, ' ').trim();
    }

    function buildQueries(movie) {
        var title = movieTitle(movie);
        var original = altTitle(movie);
        var year = movieYear(movie);
        var queries = [buildQuery(movie), title, noDash(title), original, noDash(original)];
        var clean = cleanText([title, original].join(' '));

        if (year) {
            queries.push(title + ' ' + year);
            queries.push(noDash(title) + ' ' + year);
            queries.push(original + ' ' + year);
            queries.push(noDash(original) + ' ' + year);
        }

        if (clean.indexOf('ван пис') > -1 || clean.indexOf('one piece') > -1) {
            queries.push('Ван-Пис');
            queries.push('Ван Пис');
            queries.push('One Piece');
            if (year) {
                queries.push('Ван-Пис ' + year);
                queries.push('Ван Пис ' + year);
                queries.push('One Piece ' + year);
            }
        }

        return unique(queries);
    }

    function movieFromFullEvent(event) {
        var candidates = [
            event && event.data && event.data.movie,
            event && event.data && event.data.card,
            event && event.data,
            event && event.object && event.object.movie,
            event && event.object && event.object.card,
            event && event.object && event.object.object,
            event && event.object && event.object.activity && event.object.activity.movie,
            event && event.object && event.object.activity && event.object.activity.card,
            event && event.object && event.object.activity && event.object.activity.object
        ];

        for (var i = 0; i < candidates.length; i++) {
            if (movieTitle(candidates[i]) || altTitle(candidates[i])) {
                log('movieFromFullEvent: found movie', {
                    index: i,
                    title: movieTitle(candidates[i]),
                    original: altTitle(candidates[i]),
                    keys: Object.keys(candidates[i] || {})
                });

                return candidates[i];
            }
        }

        warn('movieFromFullEvent: movie not found', {
            event_type: event && event.type,
            data_keys: event && event.data ? Object.keys(event.data) : [],
            object_keys: event && event.object ? Object.keys(event.object) : []
        });

        return {};
    }

    function movieFromDom() {
        var title = $('.full-start-new__title, .full-start__title, .full__title').first().text().trim();
        var year = $('.tag--year div, .full-start-new__head').first().text().match(/\d{4}/);

        if (title) {
            log('movieFromDom: found title', {
                title: title,
                year: year ? year[0] : ''
            });

            return {
                title: title,
                name: title,
                release_date: year ? year[0] + '-01-01' : ''
            };
        }

        warn('movieFromDom: title not found');

        return {};
    }

    function episodeNumber(title) {
        var match = (title || '').match(/(?:сер(?:ия|\.?)|эп(?:изод|\.?)|episode|ep\.?)\s*(\d{1,5})/i);
        if (match) return parseInt(match[1], 10);

        match = (title || '').match(/\b(\d{1,5})\s*(?:сер(?:ия|\.?)|эп(?:изод|\.?)|episode|ep\.?)/i);
        return match ? parseInt(match[1], 10) : 0;
    }

    function formatDuration(seconds) {
        seconds = parseInt(seconds || 0, 10);
        if (!seconds) return '';

        var hours = Math.floor(seconds / 3600);
        var minutes = Math.floor((seconds % 3600) / 60);
        var rest = seconds % 60;

        function two(n) {
            return n < 10 ? '0' + n : '' + n;
        }

        return hours ? hours + ':' + two(minutes) + ':' + two(rest) : minutes + ':' + two(rest);
    }

    function openRutube(element) {
        var id = element.rutube_id || element.id;
        var url = element.embed_url || ('https://rutube.ru/play/embed/' + id);

        if (Lampa.Favorite && element.movie) {
            Lampa.Favorite.add('history', element.movie, 100);
        }

        if (Lampa.Iframe && Lampa.Iframe.show) {
            Lampa.Iframe.show({ url: url });
        }
        else if (window.open) {
            window.open(element.rutube_url || ('https://rutube.ru/video/' + id + '/'), '_blank');
        }
        else {
            Lampa.Noty.show('Не удалось открыть Rutube на этом устройстве');
        }
    }

    function mapVideo(item, movie) {
        var image = item.thumbnail_url || item.preview_url || item.picture_url || '';
        var subtitle = [];
        var ep = episodeNumber(item.title);

        if (ep) subtitle.push('Серия ' + ep);
        if (item.duration) subtitle.push(formatDuration(item.duration));
        if (item.author && item.author.name) subtitle.push(item.author.name);

        return {
            id: item.id,
            title: item.title || 'Rutube',
            name: item.title || 'Rutube',
            original_title: item.title || '',
            overview: item.description || '',
            subtitle: subtitle.join(' / '),
            release_date: item.created_ts || item.publication_ts || '',
            img: image,
            poster: image,
            poster_path: image,
            background_image: image,
            rutube_id: item.id,
            rutube_url: item.video_url || ('https://rutube.ru/video/' + item.id + '/'),
            embed_url: item.embed_url || ('https://rutube.ru/play/embed/' + item.id),
            episode_number: ep,
            movie: movie
        };
    }

    function sourceCard(author, query, movie) {
        return {
            id: 'author_' + author.id,
            title: 'Собрать серии: ' + author.name,
            name: 'Собрать серии: ' + author.name,
            subtitle: 'Канал Rutube',
            source_author_id: author.id,
            source_query: query,
            is_author_source: true,
            movie: movie
        };
    }

    function playlistCard(playlist, movie) {
        return {
            id: 'playlist_' + playlist.id,
            title: playlist.title,
            name: playlist.title,
            subtitle: 'Закрепленный плейлист Rutube',
            source_playlist_id: playlist.id,
            is_playlist_source: true,
            movie: movie
        };
    }

    function pinnedPlaylistsFor(movie) {
        var haystack = cleanText([
            movieTitle(movie),
            altTitle(movie),
            movie && movie.title,
            movie && movie.name,
            movie && movie.original_title,
            movie && movie.original_name
        ].join(' '));

        return PINNED_PLAYLISTS.filter(function (playlist) {
            return playlist.aliases.some(function (alias) {
                return haystack.indexOf(cleanText(alias)) > -1;
            });
        });
    }

    function relevantToMovie(item, movie, query) {
        var title = cleanText(item.title);
        var primary = cleanText(movieTitle(movie));
        var original = cleanText(altTitle(movie));
        var q = cleanText(query);

        if (!title) return false;
        if (primary && title.indexOf(primary) > -1) return true;
        if (original && original !== primary && title.indexOf(original) > -1) return true;
        if (q && title.indexOf(q) > -1) return true;

        return false;
    }

    function sortEpisodes(items) {
        return items.sort(function (a, b) {
            if (a.is_author_source || b.is_author_source) return a.is_author_source ? -1 : 1;
            if (a.episode_number && b.episode_number) return a.episode_number - b.episode_number;
            if (a.episode_number) return -1;
            if (b.episode_number) return 1;
            return 0;
        });
    }

    function Api() {
        this.network = new Lampa.Reguest();
    }

    Api.prototype.fetch = function (url, onComplete, onError, label) {
        var self = this;
        var proxy = PROXY_URL + '?url=' + encodeURIComponent(url);

        log('fetch:proxy-request', {
            label: label,
            url: url,
            proxy: proxy
        });

        this.network.clear();
        this.network.timeout(15000);
        this.network.silent(proxy, function (data) {
            log('fetch:proxy-response', {
                label: label,
                ok: true,
                has_results: !!(data && data.results)
            });

            onComplete(data);
        }, function (proxyError) {
            warn('fetch:proxy-error', {
                label: label,
                url: url,
                proxy: proxy,
                status: proxyError && proxyError.status,
                text: proxyError && (proxyError.responseText || proxyError.message)
            });

            self.network.clear();
            self.network.timeout(15000);
            self.network.native(url, function (data) {
                log('fetch:native-response', {
                    label: label,
                    ok: true,
                    has_results: !!(data && data.results)
                });

                onComplete(data);
            }, function (nativeError) {
                warn('fetch:native-error', {
                    label: label,
                    url: url,
                    status: nativeError && nativeError.status,
                    text: nativeError && (nativeError.responseText || nativeError.message)
                });

                onError();
            });
        });
    };

    Api.prototype.search = function (object, onComplete, onError) {
        var movie = object.movie || {};
        var queries = object.queries || buildQueries(movie);
        var query = object.search || queries[0] || '';
        var page = object.page || 1;
        var self = this;

        log('search:start', {
            page: page,
            search: object.search,
            queries: queries,
            movie_title: movieTitle(movie),
            movie_original: altTitle(movie),
            movie_keys: Object.keys(movie || {})
        });

        if (object.search && queries.indexOf(object.search) === -1) {
            queries.unshift(object.search);
        }

        if (!query) {
            warn('search:no-query', {
                movie_keys: Object.keys(movie || {})
            });
            Lampa.Noty.show('Rutube: не удалось получить название из карточки');
            onComplete({ results: [], total_pages: 1 });
            return;
        }

        function searchAt(index) {
            query = queries[index] || query;

            var url = 'https://rutube.ru/api/search/video/?query=' + encodeURIComponent(query) + '&page=' + page + '&format=json';

            log('search:request', {
                index: index,
                query: query,
                url: url
            });

            self.fetch(url, function (data) {
                var results = (data.results || []).filter(function (item) {
                    return item && item.id && !item.is_deleted && !item.is_hidden;
                });

                log('search:response', {
                    query: query,
                    raw_count: data.results ? data.results.length : 0,
                    filtered_count: results.length,
                    has_next: data.has_next,
                    first_title: results[0] && results[0].title
                });

                if (!results.length && page === 1 && index < queries.length - 1) {
                    searchAt(index + 1);
                    return;
                }

                var mapped = results.map(function (item) {
                    return mapVideo(item, movie);
                });

                if (page === 1 && isSerial(movie)) {
                    var seen = {};
                    var authors = [];

                    results.forEach(function (item) {
                        if (item.author && item.author.id && !seen[item.author.id]) {
                            seen[item.author.id] = true;
                            authors.push(item.author);
                        }
                    });

                    authors.slice(0, 3).reverse().forEach(function (author) {
                        mapped.unshift(sourceCard(author, query, movie));
                    });

                    pinnedPlaylistsFor(movie).reverse().forEach(function (playlist) {
                        mapped.unshift(playlistCard(playlist, movie));
                    });

                    mapped = sortEpisodes(mapped);
                }
                else if (page === 1) {
                    pinnedPlaylistsFor(movie).reverse().forEach(function (playlist) {
                        mapped.unshift(playlistCard(playlist, movie));
                    });
                }

                log('search:complete', {
                    query: query,
                    mapped_count: mapped.length,
                    first_title: mapped[0] && mapped[0].title
                });

                if (!mapped.length && page === 1) {
                    Lampa.Noty.show('Rutube: ничего не найдено по запросу "' + query + '"');
                }

                onComplete({
                    results: mapped,
                    total_pages: data.num_pages || (data.has_next ? page + 1 : page) || 1
                });
            }, function () {
                warn('search:error', {
                    query: query,
                    url: url,
                    next_fallback: page === 1 && index < queries.length - 1
                });

                if (page === 1 && index < queries.length - 1) {
                    searchAt(index + 1);
                }
                else {
                    onError();
                }
            }, 'search');
        }

        searchAt(0);
    };

    Api.prototype.playlist = function (object, onComplete, onError) {
        var movie = object.movie || {};
        var page = object.page || 1;
        var url = 'https://rutube.ru/api/playlist/custom/' + object.source_playlist_id + '/videos?page=' + page + '&format=json';

        log('playlist:request', {
            playlist_id: object.source_playlist_id,
            page: page,
            url: url,
            movie_title: movieTitle(movie)
        });

        this.fetch(url, function (data) {
            var mapped = (data.results || []).filter(function (item) {
                return item && item.id && !item.is_deleted && !item.is_hidden;
            }).map(function (item) {
                return mapVideo(item, movie);
            });

            log('playlist:response', {
                playlist_id: object.source_playlist_id,
                raw_count: data.results ? data.results.length : 0,
                mapped_count: mapped.length,
                has_next: data.has_next,
                num_pages: data.num_pages,
                first_title: mapped[0] && mapped[0].title
            });

            onComplete({
                results: sortEpisodes(mapped),
                total_pages: data.num_pages || (data.has_next ? page + 1 : page) || 1
            });
        }, function () {
            warn('playlist:error', {
                playlist_id: object.source_playlist_id,
                page: page,
                url: url
            });

            Lampa.Noty.show('Rutube: ошибка загрузки плейлиста ' + object.source_playlist_id);
            onError();
        }, 'playlist');
    };

    Api.prototype.channel = function (object, onComplete, onError) {
        var movie = object.movie || {};
        var batch = object.page || 1;
        var query = object.source_query || buildQuery(movie);
        var scanPages = 6;
        var startPage = (batch - 1) * scanPages + 1;
        var endPage = startPage + scanPages - 1;
        var collected = [];
        var maxPage = endPage;
        var hasMore = false;
        var self = this;

        function loadPage(page) {
            var url = 'https://rutube.ru/api/video/person/' + object.source_author_id + '/?page=' + page + '&format=json&origin__type=rtb,rst,ifrm,rspa';

            log('channel:request', {
                author_id: object.source_author_id,
                page: page,
                url: url,
                query: query
            });

            self.fetch(url, function (data) {
                maxPage = data.num_pages || maxPage;
                hasMore = !!data.has_next;

                (data.results || []).filter(function (item) {
                    return item && item.id && !item.is_deleted && !item.is_hidden && relevantToMovie(item, movie, query);
                }).forEach(function (item) {
                    collected.push(mapVideo(item, movie));
                });

                log('channel:response', {
                    author_id: object.source_author_id,
                    page: page,
                    raw_count: data.results ? data.results.length : 0,
                    collected_count: collected.length,
                    has_next: data.has_next
                });

                if (page < endPage && data.has_next) {
                    loadPage(page + 1);
                }
                else {
                    log('channel:complete', {
                        author_id: object.source_author_id,
                        collected_count: collected.length,
                        total_pages: maxPage ? Math.ceil(maxPage / scanPages) : (hasMore ? batch + 1 : batch)
                    });

                    onComplete({
                        results: sortEpisodes(collected),
                        total_pages: maxPage ? Math.ceil(maxPage / scanPages) : (hasMore ? batch + 1 : batch)
                    });
                }
            }, function () {
                warn('channel:error', {
                    author_id: object.source_author_id,
                    page: page,
                    collected_count: collected.length
                });

                if (collected.length) {
                    onComplete({
                        results: sortEpisodes(collected),
                        total_pages: hasMore ? batch + 1 : batch
                    });
                }
                else {
                    onError();
                }
            }, 'channel');
        }

        loadPage(startPage);
    };

    Api.prototype.load = function (object, onComplete, onError) {
        if (object.source_playlist_id) this.playlist(object, onComplete, onError);
        else if (object.source_author_id) this.channel(object, onComplete, onError);
        else this.search(object, onComplete, onError);
    };

    Api.prototype.clear = function () {
        this.network.clear();
    };

    var api = new Api();

    function RutubeComponent(object) {
        var component = new Lampa.InteractionCategory(object);

        component.create = function () {
            log('component:create', {
                title: object.title,
                search: object.search,
                source_playlist_id: object.source_playlist_id,
                source_author_id: object.source_author_id,
                page: object.page,
                movie_title: movieTitle(object.movie || {})
            });

            api.load(object, this.build.bind(this), this.empty.bind(this));
        };

        component.nextPageReuest = function (object, resolve, reject) {
            log('component:nextPage', {
                page: object.page,
                search: object.search,
                source_playlist_id: object.source_playlist_id,
                source_author_id: object.source_author_id
            });

            api.load(object, resolve.bind(component), reject.bind(component));
        };

        component.cardRender = function (object, element, card) {
            card.onMenu = false;
            card.onEnter = function () {
                if (element.is_playlist_source) {
                    Lampa.Activity.push({
                        url: '',
                        title: element.title,
                        component: COMPONENT_ID,
                        movie: element.movie || object.movie,
                        source_playlist_id: element.source_playlist_id,
                        page: 1
                    });
                }
                else if (element.is_author_source) {
                    Lampa.Activity.push({
                        url: '',
                        title: element.title,
                        component: COMPONENT_ID,
                        movie: element.movie || object.movie,
                        search: element.source_query,
                        source_query: element.source_query,
                        source_author_id: element.source_author_id,
                        page: 1
                    });
                }
                else {
                    openRutube(element);
                }
            };
        };

        return component;
    }

    function loadRutube(movie) {
        var queries = buildQueries(movie);
        var pinned = pinnedPlaylistsFor(movie);

        log('loadRutube', {
            title: movieTitle(movie),
            original: altTitle(movie),
            queries: queries,
            pinned: pinned.map(function (playlist) {
                return playlist.id;
            }),
            movie_keys: Object.keys(movie || {})
        });

        if (pinned.length) {
            Lampa.Component.add(COMPONENT_ID, RutubeComponent);
            Lampa.Activity.push({
                url: '',
                title: pinned[0].title,
                component: COMPONENT_ID,
                movie: movie,
                source_playlist_id: pinned[0].id,
                page: 1
            });

            return;
        }

        if (!queries.length) {
            warn('loadRutube:no-query-use-default-playlist');

            Lampa.Component.add(COMPONENT_ID, RutubeComponent);
            Lampa.Activity.push({
                url: '',
                title: PINNED_PLAYLISTS[0].title,
                component: COMPONENT_ID,
                movie: {
                    title: 'Ван-Пис',
                    name: 'Ван-Пис',
                    release_date: '1999-01-01'
                },
                source_playlist_id: PINNED_PLAYLISTS[0].id,
                page: 1
            });

            return;
        }

        Lampa.Component.add(COMPONENT_ID, RutubeComponent);
        Lampa.Activity.push({
            url: '',
            title: 'Rutube',
            component: COMPONENT_ID,
            search: queries[0] || '',
            queries: queries,
            movie: movie,
            page: 1
        });
    }

    function addFullButton() {
        var button = '' +
            '<div class="full-start__button selector view--rutube_auto" data-subtitle="Rutube auto">' +
            '<svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg">' +
            '<path d="M7 15.5C7 11.9 9.9 9 13.5 9h21C38.1 9 41 11.9 41 15.5v17c0 3.6-2.9 6.5-6.5 6.5h-21C9.9 39 7 36.1 7 32.5v-17Z" stroke="currentColor" stroke-width="3"/>' +
            '<path d="M21 18l10 6-10 6V18Z" fill="currentColor"/>' +
            '</svg><span>Rutube</span></div>';

        function bindButton(btn, movieGetter) {
            btn.on('hover:enter', function () {
                var movie = movieGetter ? movieGetter() : {};

                if (!movieTitle(movie) && !altTitle(movie)) {
                    movie = movieFromDom();
                }

                loadRutube(movie);
            });
        }

        function inject(render, movieGetter, reason) {
            if (!render || !render.length) return false;
            if (render.find('.view--rutube_auto').length) return true;

            var btn = $(button);
            bindButton(btn, movieGetter);

            var container = render.find('.buttons--container').first();
            var torrent = container.find('.view--torrent').first();

            if (container.length) {
                if (torrent.length) torrent.after(btn);
                else container.append(btn);

                log('full:button-added', {
                    reason: reason,
                    place: 'buttons--container',
                    buttons_count: container.find('> .full-start__button').not('.hide').length
                });

                return true;
            }

            torrent = render.find('.view--torrent').first();

            if (torrent.length) {
                torrent.after(btn);

                log('full:button-added', {
                    reason: reason,
                    place: 'after-view-torrent'
                });

                return true;
            }

            var fallback = render.find('.full-start-new__buttons, .full-start__buttons, .full-start').first();

            if (fallback.length) {
                fallback.append(btn);

                log('full:button-added', {
                    reason: reason,
                    place: 'fallback-visible'
                });

                return true;
            }

            return false;
        }

        Lampa.Listener.follow('full', function (event) {
            if (event.type !== 'complite' && event.type !== 'create') return;

            log('full:event', {
                type: event.type,
                data_keys: event.data ? Object.keys(event.data) : [],
                object_keys: event.object ? Object.keys(event.object) : []
            });

            var render = event.object.activity.render();
            if (render.find('.view--rutube_auto').length) {
                log('full:button-exists');
                return;
            }

            inject(render, function () {
                return movieFromFullEvent(event);
            }, 'full-event');
        });

        setInterval(function () {
            var render = $('.full, .full-start, .full-start-new, body').first();

            inject(render, function () {
                return movieFromDom();
            }, 'interval');
        }, 1500);
    }

    function startPlugin() {
        if (window.rutube_auto_source_ready) return;
        window.rutube_auto_source_ready = true;

        Lampa.Manifest.plugins = {
            type: 'video',
            version: VERSION,
            name: 'Rutube auto',
            description: 'Автопоиск Rutube по карточке Lampa',
            component: COMPONENT_ID,
            onContextMenu: function () {
                return {
                    name: 'Rutube',
                    description: 'Найти на Rutube'
                };
            },
            onContextLauch: function (movie) {
                loadRutube(movie);
            }
        };

        Lampa.Component.add(COMPONENT_ID, RutubeComponent);
        addFullButton();
        Lampa.Listener.send(PLUGIN_ID, 'ready');
    }

    if (window.appready) {
        startPlugin();
    }
    else {
        Lampa.Listener.follow('app', function (event) {
            if (event.type === 'ready') startPlugin();
        });
    }
})();
