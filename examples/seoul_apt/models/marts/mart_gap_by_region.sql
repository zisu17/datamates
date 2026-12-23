-- 구별 전세가율. 단지마다 «전세 보증금 중위 ÷ 매매가 중위» 를 낸 다음(fct_gap_complex) 그 중위를 쓴다.
--
-- 구 전체의 전세 중위를 매매 중위로 바로 나누지 않는다. 두 자료의 단지 구성이 달라서, 재건축 단지의
-- 매매만 몇 건 잡히면 분모만 뛴다. 같은 단지·면적대끼리 비교한 다음 모은다.
select
    window_months,
    coalesce(g.sigungu_name, '서울 전체')                        as sigungu_name,
    coalesce(area_band, '전체')                                  as area_band,
    coalesce({{ area_band_sort('area_band') }}, 0)               as area_band_sort,
    cast(median(jeonse_ratio::decimal(9, 4)) as decimal(9, 2))   as jeonse_ratio,
    {{ whole('median(gap_manwon)') }}                            as gap_manwon,
    {{ whole('median(trade_median_manwon)') }}                   as trade_median_manwon,
    {{ whole('median(jeonse_median_manwon)') }}                  as jeonse_median_manwon,
    count(*)                                                     as complex_count,
    sum(trade_count)::bigint                                     as trade_count,
    sum(jeonse_count)::bigint                                    as jeonse_count
from {{ ref('fct_gap_complex') }}
join {{ ref('dim_region') }} g using (sigungu_code)
group by grouping sets ((window_months, g.sigungu_name, area_band), (window_months, g.sigungu_name),
                        (window_months, area_band), (window_months))
