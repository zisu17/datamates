-- 마트의 한 행이 무엇인지: 월·구가 한 행, 기간·구·면적대가 한 행이다.
select 'mart_market_monthly' as model, concat_ws(' ', sigungu_name, deal_month) as key, count(*) as n
from {{ ref('mart_market_monthly') }} group by all having count(*) > 1
union all
select 'mart_gap_by_region', concat_ws(' ', window_months, sigungu_name, area_band), count(*)
from {{ ref('mart_gap_by_region') }} group by all having count(*) > 1
